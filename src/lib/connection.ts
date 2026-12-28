// Which link between the computer and the synth is working, and what to say when one is not.

import { inDesktopApp } from './midi/ports';

export type MidiAccess = 'unasked' | 'ready' | 'refused' | 'unavailable';
export type LightState = 'off' | 'ok' | 'wait' | 'bad';

export interface Light {
  id: 'midi' | 'synth' | 'in' | 'out';
  label: string;
  state: LightState;
  /** Said in the tooltip and to screen readers. */
  text: string;
}

/**
 * How long a traffic light stays on after a message. The lights are read this often too, so one
 * changes at most five times a second.
 */
export const TRAFFIC_MS = 200;

export interface LinkFacts {
  access: MidiAccess;
  status: 'idle' | 'searching' | 'connected' | 'error';
  demo: boolean;
  /** Times of the latest message each way, on the clock of `now`. */
  lastIn: number;
  lastOut: number;
  now: number;
}

const ACCESS: Record<MidiAccess, [LightState, string]> = {
  unasked: ['off', 'not asked yet'],
  ready: ['ok', 'allowed'],
  refused: ['bad', 'refused'],
  unavailable: ['bad', 'not available'],
};

export function linkLights({ access, status, demo, lastIn, lastOut, now }: LinkFacts): Light[] {
  const midi: [LightState, string] = demo ? ['off', 'not used by the demo synth'] : ACCESS[access];
  const synth: [LightState, string] =
    status === 'connected'
      ? ['ok', 'answered']
      : status === 'searching'
        ? ['wait', 'asking']
        : status === 'error' && access === 'ready'
          ? ['bad', 'no answer']
          : ['off', 'not connected'];
  const traffic = (at: number, on: string): [LightState, string] => (now - at < TRAFFIC_MS ? ['ok', on] : ['off', 'quiet']);
  const light = (id: Light['id'], label: string, [state, text]: [LightState, string]): Light => ({ id, label, state, text });
  return [
    light('midi', 'MIDI', midi),
    light('synth', 'Synth', synth),
    light('in', 'In', traffic(lastIn, 'receiving')),
    light('out', 'Out', traffic(lastOut, 'sending')),
  ];
}

export const PROBLEMS = {
  unavailable: 'This browser cannot use MIDI. Use Chrome, Edge or Firefox, or try the demo synth.',
  refused: "MIDI access was refused. Allow MIDI for this page in the browser's site settings, then reload.",
  noPorts: 'No MIDI ports found. Plug in your MIDI interface, then press Connect.',
  noAnswer: 'The synth did not answer. Check both MIDI cables, its MIDI channel and device ID, and that SysEx is on.',
  synthShared: 'Another copy of the plugin plays this synth too. The synth keeps only the sound it was sent last.',
};

/** True in a browser that has no Web MIDI; the desktop app has its own. */
export function lacksMidi(scope: object = globalThis, nav: object | undefined = globalThis.navigator): boolean {
  return !inDesktopApp(scope) && !!nav && !('requestMIDIAccess' in nav);
}

/** Why the computer's MIDI ports could not be opened. */
export function accessFailure(e: unknown, noMidi: boolean): { access: MidiAccess; message: string } {
  if (noMidi) return { access: 'unavailable', message: PROBLEMS.unavailable };
  const name = e instanceof Error || e instanceof DOMException ? e.name : '';
  if (name === 'SecurityError' || name === 'NotAllowedError') return { access: 'refused', message: PROBLEMS.refused };
  return { access: 'unavailable', message: e instanceof Error ? e.message : String(e) };
}
