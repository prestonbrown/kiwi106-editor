// MIDI through the desktop app's Rust side. Messages come stamped with Rust's clock at arrival;
// pageOffset puts them on performance.now()'s scale, which is what Web MIDI listeners get.

import { type ClockLink, type ClockOptions, type ClockState, pageClock } from './clock-link';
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
/** Rust's answer to opening an input that is not there (`INPUT_GONE` in midi.rs). */
const INPUT_GONE = 'That MIDI input is gone';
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

  /** Rust's handles on the two ports. */
  get handles(): { input: number; output: number } {
    return { input: this.input, output: this.output };
  }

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
        this.pacer.sent(data);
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
      ports.announce();
    });
    await backend.invoke('midi_watch', { onChange });
    return ports;
  }

  /** Has the listeners look at the ports. */
  private announce(): void {
    for (const l of this.changed) l();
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

  /**
   * Rust relays the clock between ports of its own, so that no tick waits for the page, and
   * says only what changed. A synth that is not on these ports (the demo) is clocked from here, and
   * so is one whose ports the system will not open twice.
   */
  relayClock(sourceId: string, synth: Transport, options: ClockOptions): ClockLink {
    if (!(synth instanceof NativeTransport)) return pageClock(this, sourceId, synth, options);
    const { arpStep, onState, onError } = options;
    let stopped = false;
    // What Rust had already said may arrive after the news that the source has gone.
    let gone = false;
    let unwatch = () => {};
    let handle: number | null = null;
    let here: ClockLink | null = null;
    let step = arpStep();
    const sent = step;
    const report = (e: unknown) => onError(asError(e));
    const lost = () => {
      gone = true;
      // Rust says nothing more once the source's port has gone.
      onState({ bpm: null, running: false, beat: false });
      onError(new PortGoneError());
    };
    const close = (h: number) => this.backend.invoke('midi_close', { handle: h }).catch(report);
    const setStep = () => this.backend.invoke('midi_clock_step', { handle, arpStep: step }).catch(report);
    const onChange = this.backend.channel<ClockState>((state) => {
      if (!stopped && !gone) onState(state);
    });
    void this.backend
      .invoke<number>('midi_clock_start', { source: sourceId, ...synth.handles, arpStep: sent, onState: onChange })
      .then((h) => {
        if (stopped) return void close(h);
        handle = h;
        const late = this.gone.has(h);
        unwatch = this.watch(h, lost);
        // The look at the ports that came with the news was before anyone knew what it meant.
        if (late) this.announce();
        if (step !== sent) void setStep();
      })
      .catch((e) => {
        if (stopped) return;
        if (e !== INPUT_GONE) {
          here = pageClock(this, sourceId, synth, options);
          return;
        }
        lost();
        // It may be back already.
        this.announce();
      });
    return {
      refresh: () => {
        const next = arpStep();
        if (stopped || next === step) return;
        step = next;
        if (handle !== null) void setStep();
      },
      stop: () => {
        stopped = true;
        unwatch();
        here?.stop();
        if (handle !== null) void close(handle);
      },
    };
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
