// MIDI through the desktop app's Rust side. Messages come stamped with Rust's clock at arrival;
// pageOffset puts them on performance.now()'s scale, which is what Web MIDI listeners get.

import type { MidiPorts, PortList } from './ports';
import { DinPacer, type MessageListener, PortGoneError, type Transport } from './transport';

/** What this needs from Tauri, so tests can stand in for it. */
export interface Backend {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /** A value to pass as a command argument, through which Rust calls `receive` in order. */
  channel<T>(receive: (value: T) => void): unknown;
}

interface Incoming {
  at: number;
  data: number[];
}

/** Rust's answer to a send on a port that has gone (`GONE` in midi.rs). */
const GONE = 'The MIDI port is gone';
const CLOCK_ROUNDS = 8;

/** Calls `onGone` if the port behind `handle` goes, until the returned function is called. */
type WatchHandle = (handle: number, onGone: () => void) => () => void;

interface PortsChanged {
  gone: number[];
}

/**
 * What to add to a Rust time to get a performance.now() time. Each round trip bounds the answer
 * by its own length, so the fastest one is used.
 */
export async function pageOffset(backend: Backend, now: () => number = () => performance.now()): Promise<number> {
  let best = Infinity;
  let offset = 0;
  for (let i = 0; i < CLOCK_ROUNDS; i++) {
    const before = now();
    const rust = await backend.invoke<number>('midi_now');
    const trip = now() - before;
    if (trip < best) {
      best = trip;
      offset = before + trip / 2 - rust;
    }
  }
  return offset;
}

async function openInput(backend: Backend, id: string, sysex: boolean, offset: number, listener: MessageListener): Promise<number> {
  const onMessage = backend.channel<Incoming>((m) => listener(Uint8Array.from(m.data), m.at + offset));
  return backend.invoke<number>('midi_open_input', { id, sysex, onMessage });
}

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

export class NativeTransport implements Transport {
  private listeners = new Set<MessageListener>();
  private readonly pacer = new DinPacer();
  /** Commands go one at a time, so they reach Rust in the order they were made. */
  private queue: Promise<unknown> = Promise.resolve();
  /** How the latest send went: null if it was accepted. */
  private last: Promise<Error | null> = Promise.resolve(null);
  private closed = false;
  private lost: PortGoneError | null = null;
  private unwatch: (() => void)[] = [];
  private input = 0;
  private output = 0;

  private constructor(
    readonly name: string,
    private readonly backend: Backend,
    private readonly onError: (e: Error) => void,
  ) {}

  /** Either port going ends the pair. */
  private lose(): void {
    if (this.lost || this.closed) return;
    this.lost = new PortGoneError();
    this.onError(this.lost);
  }

  private checkUsable(): void {
    if (this.lost) throw this.lost;
    if (this.closed) throw new Error('The MIDI port is closed');
  }

  static async open(
    backend: Backend,
    name: string,
    inputId: string,
    outputId: string,
    onError: (e: Error) => void,
    watch: WatchHandle,
  ): Promise<NativeTransport> {
    const t = new NativeTransport(name, backend, onError);
    const offset = await pageOffset(backend);
    t.input = await openInput(backend, inputId, true, offset, (bytes, at) => {
      for (const l of t.listeners) l(bytes, at);
    });
    try {
      t.output = await backend.invoke<number>('midi_open_output', { id: outputId });
    } catch (e) {
      await backend.invoke('midi_close', { handle: t.input });
      throw asError(e);
    }
    t.unwatch = [t.input, t.output].map((handle) => watch(handle, () => t.lose()));
    return t;
  }

  send(bytes: Uint8Array): void {
    if (this.closed || this.lost) return;
    // Copied now: the caller may reuse the buffer before its turn comes.
    this.last = this.post(Array.from(bytes));
  }

  /** Queues one send, and resolves to why it failed, or null. */
  private post(data: number[]): Promise<Error | null> {
    const sent = this.queue.then(async () => {
      try {
        await this.backend.invoke('midi_send', { handle: this.output, bytes: data });
        this.pacer.sent(data.length);
      } catch (e) {
        if (e === GONE) {
          this.lose();
          return this.lost;
        }
        const error = asError(e);
        this.onError(error);
        return error;
      }
      return null;
    });
    this.queue = sent;
    return sent;
  }

  /**
   * Rejects if the send just before this call could not be made, or may not have arrived. Earlier
   * failures were reported through onError and belong to other writes.
   */
  async drain(): Promise<void> {
    const last = this.last;
    this.last = Promise.resolve(null);
    const failed = await last;
    await this.queue;
    this.checkUsable();
    if (failed) throw failed;
    await this.pacer.drain();
    // The port may have gone while the bytes were on the cable. An empty send only asks.
    await this.post([]);
    this.checkUsable();
  }

  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** What was already sent still goes out. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.listeners.clear();
    for (const stop of this.unwatch) stop();
    this.queue = this.queue.then(async () => {
      try {
        await this.backend.invoke('midi_close', { handle: this.input });
        await this.backend.invoke('midi_close', { handle: this.output });
      } catch (e) {
        this.onError(asError(e));
      }
    });
  }
}

export class NativeMidiPorts implements MidiPorts {
  private changed = new Set<() => void>();
  private names = new Map<string, string>();
  /** Handles whose port has gone. The news can arrive before the handle itself does. */
  private gone = new Set<number>();
  private watched = new Map<number, () => void>();

  private constructor(private readonly backend: Backend) {}

  static async create(backend: Backend): Promise<NativeMidiPorts> {
    const ports = new NativeMidiPorts(backend);
    await backend.invoke('midi_reset');
    const onChange = backend.channel<PortsChanged>(({ gone }) => {
      // First, so that a change listener already knows what it lost.
      for (const handle of gone) ports.lose(handle);
      for (const l of ports.changed) l();
    });
    await backend.invoke('midi_watch', { onChange });
    return ports;
  }

  private lose(handle: number): void {
    this.gone.add(handle);
    this.watched.get(handle)?.();
    this.watched.delete(handle);
  }

  private readonly watch: WatchHandle = (handle, onGone) => {
    if (this.gone.has(handle)) onGone();
    else this.watched.set(handle, onGone);
    return () => void this.watched.delete(handle);
  };

  async list(): Promise<PortList> {
    const list = await this.backend.invoke<PortList>('midi_ports');
    this.names = new Map(list.outputs.map((p) => [p.id, p.name]));
    return list;
  }

  onChange(listener: () => void): () => void {
    this.changed.add(listener);
    return () => this.changed.delete(listener);
  }

  open(inputId: string, outputId: string, onError: (e: Error) => void): Promise<Transport> {
    return NativeTransport.open(this.backend, this.names.get(outputId) ?? 'MIDI', inputId, outputId, onError, this.watch);
  }

  listen(inputId: string, listener: MessageListener, onError: (e: Error) => void): () => void {
    let stopped = false;
    let unwatch = () => {};
    const handle = pageOffset(this.backend)
      .then((offset) =>
        openInput(this.backend, inputId, false, offset, (bytes, at) => {
          if (!stopped) listener(bytes, at);
        }),
      )
      .then((h) => {
        if (!stopped) unwatch = this.watch(h, () => onError(new PortGoneError()));
        return h;
      })
      .catch((e) => {
        if (!stopped) onError(asError(e));
        return null;
      });
    return () => {
      stopped = true;
      unwatch();
      void handle.then((h) => h !== null && this.backend.invoke('midi_close', { handle: h })).catch((e) => onError(asError(e)));
    };
  }
}
