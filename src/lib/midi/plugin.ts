// MIDI through the plugin (plugin/src/Editor.cpp), which holds the ports itself so it can play with its window closed.

import type { MidiPorts, PortInfo } from './ports';
import { DinPacer, PortGoneError, type MessageListener, type Transport } from './transport';

interface JuceBackend {
  addEventListener(event: string, listener: (payload: never) => void): unknown;
  removeEventListener(token: unknown): void;
  emitEvent(event: string, payload: unknown): void;
}

interface PluginPorts {
  inputs: string[];
  outputs: string[];
  /** The plugin's own ports, empty while it has none open or is only trying some. */
  input: string;
  output: string;
  /** Another copy of the plugin is on the same synth. */
  shared: boolean;
}

const backend = (): JuceBackend => (globalThis as unknown as { __JUCE__: { backend: JuceBackend } }).__JUCE__.backend;

const waiting = new Map<number, (result: never) => void>();
let calls = 0;

/** Calls a function the plugin registered with withNativeFunction. */
function call<T>(name: string, ...params: unknown[]): Promise<T> {
  if (calls === 0) {
    backend().addEventListener('__juce__complete', ({ promiseId, result }: { promiseId: number; result: never }) => {
      waiting.get(promiseId)?.(result);
      waiting.delete(promiseId);
    });
  }
  const resultId = ++calls;
  return new Promise<T>((resolve) => {
    waiting.set(resultId, resolve);
    backend().emitEvent('__juce__invoke', { name, params, resultId });
  });
}

class PluginTransport implements Transport {
  private listeners = new Set<MessageListener>();
  private readonly pacer = new DinPacer();
  private readonly receiving: unknown;
  stopWatching: () => void = () => {};

  constructor(readonly name: string) {
    this.receiving = backend().addEventListener('kiwiReceive', (bytes: number[]) => {
      const message = Uint8Array.from(bytes);
      for (const l of this.listeners) l(message, performance.now());
    });
  }

  send(bytes: Uint8Array): void {
    backend().emitEvent('kiwiSend', Array.from(bytes));
    this.pacer.sent(bytes);
  }

  drain(): Promise<void> {
    return this.pacer.drain();
  }

  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The plugin keeps ports on which a Kiwi-106 has answered, and goes back to its own from any others. */
  close(): void {
    this.stopWatching();
    this.listeners.clear();
    backend().removeEventListener(this.receiving);
    backend().emitEvent('kiwiStopTrying', null);
  }
}

const WATCH_MS = 1000;
const watchers = new Set<(p: PluginPorts) => void>();
let watching: ReturnType<typeof setInterval> | undefined;

/** Calls `listener` when a port comes or goes, or the plugin gets or loses its synth. The plugin has no event for either. */
function watchPorts(listener: (p: PluginPorts) => void): () => void {
  watchers.add(listener);
  if (watching === undefined) {
    let last = '';
    watching = setInterval(async () => {
      const ports = await call<PluginPorts>('kiwiPorts');
      const now = JSON.stringify(ports);
      if (last && now !== last) for (const w of [...watchers]) w(ports);
      last = now;
    }, WATCH_MS);
  }
  return () => watchers.delete(listener);
}

/** A port's name is its id: the plugin finds the same port by name when a song is opened. */
const info = (name: string): PortInfo => ({ id: name, name });

export function pluginPorts(): MidiPorts {
  return {
    async list() {
      const p = await call<PluginPorts>('kiwiPorts');
      return { inputs: p.inputs.map(info), outputs: p.outputs.map(info) };
    },
    async inUse() {
      const { input, output } = await call<PluginPorts>('kiwiPorts');
      return input ? { input, output } : null;
    },
    async heldSound() {
      const sound = await call<number[] | null>('kiwiHeldSound');
      return sound ? Uint8Array.from(sound) : null;
    },
    onChange: (listener) => watchPorts(() => listener()),
    async open(input, output, onError) {
      if (!(await call<boolean>('kiwiOpen', input, output))) throw new Error('The plugin could not open that MIDI port');
      const transport = new PluginTransport(output);
      transport.stopWatching = watchPorts((p) => {
        if (p.inputs.includes(input) && p.outputs.includes(output)) return;
        transport.stopWatching();
        onError(new PortGoneError());
      });
      return transport;
    },
    listen: () => () => {},
    // The plugin has no other device's clock to pass on.
    relayClock: () => ({ refresh: () => {}, stop: () => {} }),
  };
}

/** The part of the app the plugin works with. */
export interface HostedApp {
  readonly status: string;
  synthShared: boolean;
  connect(): Promise<void>;
  fail(e: unknown): void;
  followSettings(values: Record<string, number>): void;
  takeHostSound(sound: Uint8Array): void;
  trackPlayed(note: number | null, on: boolean): void;
  onMove(listener: (id: string, value: number) => void): void;
  onShownSound(listener: (sound: Uint8Array, readFromSynth: boolean) => void): void;
}

/**
 * Joins the page to the plugin around it. The plugin owns the sound the song keeps: it hears of every sound and move
 * made here, and tells of the host's.
 */
export function joinPlugin(app: HostedApp): void {
  const { addEventListener, emitEvent } = {
    addEventListener: <T>(event: string, listener: (payload: T) => void) => backend().addEventListener(event, listener as (payload: never) => void),
    emitEvent: (event: string, payload: unknown) => backend().emitEvent(event, payload),
  };
  app.onMove((id, value) => emitEvent('kiwiMoved', { id, value }));
  app.onShownSound((sound, read) => emitEvent('kiwiSound', { bytes: Array.from(sound), read }));
  addEventListener<Record<string, number>>('kiwiSettings', (values) => app.followSettings(values));
  addEventListener<number[]>('kiwiState', (sound) => app.takeHostSound(Uint8Array.from(sound)));
  addEventListener<number[][]>('kiwiPlayed', (messages) => {
    for (const [status, note, velocity] of messages) {
      if ((status & 0xf0) === 0xb0) app.trackPlayed(null, false);
      else app.trackPlayed(note, (status & 0xf0) === 0x90 && velocity > 0);
    }
  });
  followPorts(app);
  emitEvent('kiwiListening', null);
}

/** Connects when there may be a synth that was not there before, and notes whether another copy plays the same one. */
function followPorts(app: HostedApp): void {
  let had = 0;
  const look = (p: PluginPorts) => {
    app.synthShared = p.shared;
    const arrived = p.outputs.length > had;
    had = p.outputs.length;
    return arrived;
  };
  void call<PluginPorts>('kiwiPorts').then((p) => {
    look(p);
    watchPorts((now) => {
      if (look(now) && app.status !== 'connected') void app.connect().catch((e) => app.fail(e));
    });
  });
}

/** Asks where to save a file and writes it. Gives the path, or null when the person canceled. */
export async function saveInPlugin(bytes: Uint8Array, name: string): Promise<string | null> {
  const saved = await call<{ path?: string; error?: string }>('kiwiSave', name, Array.from(bytes));
  if (saved.error) throw new Error(saved.error);
  return saved.path ?? null;
}
