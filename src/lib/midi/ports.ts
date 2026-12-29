// The computer's MIDI ports: Web MIDI in a browser, the Rust side inside the desktop app.

import { type ClockLink, type ClockOptions, pageClock } from './clock-link';
import { type MessageListener, type Transport, WebMidiTransport } from './transport';

export interface PortInfo {
  id: string;
  name: string;
}

export interface PortList {
  inputs: PortInfo[];
  outputs: PortInfo[];
}

export interface MidiPorts {
  list(): Promise<PortList>;
  /** Calls `listener` when a port comes or goes. */
  onChange(listener: () => void): () => void;
  /**
   * `onError` reports a send that failed after `send` had returned, and, as a PortGoneError,
   * either port going. The browser's own ports report neither.
   */
  open(inputId: string, outputId: string, onError: (e: Error) => void): Promise<Transport>;
  /** Listens to one input until the returned function is called. */
  listen(inputId: string, listener: MessageListener, onError: (e: Error) => void): () => void;
  /** In the plugin: the names of the pair it is on already, which is looked at before any other. */
  inUse?(): Promise<{ input: string; output: string } | null>;
  /** In the plugin: the sound it keeps with the song, or null when it has none yet. */
  heldSound?(): Promise<Uint8Array | null>;
  /** Runs `synth` from the clock arriving at the input `sourceId`, until stopped. */
  relayClock(sourceId: string, synth: Transport, options: ClockOptions): ClockLink;
}

/**
 * The id to keep after the list changed from `before` to `after`. An id is an address, which a
 * device may not get back when plugged in again, or may find taken, so the name decides.
 * Empty, for any port, when the chosen one is not there.
 */
export function reselect(id: string, before: PortInfo[], after: PortInfo[]): string {
  if (!id) return '';
  const name = before.find((p) => p.id === id)?.name;
  if (after.some((p) => p.id === id && p.name === name)) return id;
  return after.find((p) => p.name === name)?.id ?? '';
}

/** A port menu's choice, and the name to go back to while the chosen port is away. */
export interface Choice {
  id: string;
  away: string;
}

/** The choice after the list changed: a port that returns is chosen again, unless another was picked. */
export function follow({ id, away }: Choice, before: PortInfo[], after: PortInfo[]): Choice {
  if (id) {
    const next = reselect(id, before, after);
    return { id: next, away: next ? '' : (before.find((p) => p.id === id)?.name ?? '') };
  }
  const back = after.find((p) => p.name === away);
  return back ? { id: back.id, away: '' } : { id: '', away };
}

/** The page runs in the plugin's window (plugin/). */
export const inPlugin = (): boolean => '__JUCE__' in globalThis;

/** The page runs in the desktop app, whose webview marks itself. */
export const inDesktopApp = (scope: object = globalThis): boolean => 'isTauri' in scope;

/** Tauri code is loaded only in the desktop app. */
export async function openMidiPorts(): Promise<MidiPorts> {
  if (inDesktopApp()) {
    const [{ NativeMidiPorts }, { tauriBackend }] = await Promise.all([import('./native'), import('./tauri')]);
    return NativeMidiPorts.create(tauriBackend);
  }
  if (inPlugin()) return (await import('./plugin')).pluginPorts();
  if (!('requestMIDIAccess' in navigator)) {
    throw new Error('This browser has no Web MIDI. Use Chrome, Edge or Firefox.');
  }
  return webMidiPorts(await navigator.requestMIDIAccess({ sysex: true }));
}

export function webMidiPorts(access: MIDIAccess): MidiPorts {
  const info = (p: MIDIPort): PortInfo => ({ id: p.id, name: p.name ?? p.id });
  const ports: MidiPorts = {
    async list() {
      return { inputs: [...access.inputs.values()].map(info), outputs: [...access.outputs.values()].map(info) };
    },
    onChange(listener) {
      access.addEventListener('statechange', listener);
      return () => access.removeEventListener('statechange', listener);
    },
    async open(inputId, outputId) {
      const input = access.inputs.get(inputId);
      const output = access.outputs.get(outputId);
      if (!input || !output) throw new Error('That MIDI port is gone');
      return new WebMidiTransport({ input, output });
    },
    listen(inputId, listener) {
      const input = access.inputs.get(inputId);
      const receive = (e: MIDIMessageEvent) => {
        if (e.data) listener(e.data, e.timeStamp);
      };
      input?.addEventListener('midimessage', receive as EventListener);
      return () => input?.removeEventListener('midimessage', receive as EventListener);
    },
    relayClock: (sourceId, synth, options) => pageClock(ports, sourceId, synth, options),
  };
  return ports;
}
