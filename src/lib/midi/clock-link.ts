// A running clock relay as the app sees it, and the one that runs here in the page. The desktop
// app runs its relay in Rust instead (native.ts).

import { ClockRelay } from './clock';
import type { MidiPorts } from './ports';
import type { Transport } from './transport';

/** A source that has sent no tick for this long shows no tempo. */
const STALE_MS = 500;
const SHOW_MS = 250;

export interface ClockState {
  bpm: number | null;
  /** The synth is being clocked from the source's beat. */
  running: boolean;
  /** On for the first half of each beat. */
  beat: boolean;
}

export interface ClockOptions {
  /** Ticks in each step of the synth's arpeggio, or 0 while there is none to line up. */
  arpStep: () => number;
  /** Told what changed. */
  onState: (changed: Partial<ClockState>) => void;
  /** A PortGoneError when the source's port goes. */
  onError: (e: Error) => void;
}

export interface ClockLink {
  /** The arpeggio settings may have changed. */
  refresh(): void;
  stop(): void;
}

/** Relays the clock arriving at the input `sourceId` to `synth`. */
export function pageClock(ports: Pick<MidiPorts, 'listen'>, sourceId: string, synth: Transport, { arpStep, onState, onError }: ClockOptions): ClockLink {
  const relay = new ClockRelay((bytes) => synth.send(bytes));
  let heard = 0;
  const show = () => {
    const bpm = performance.now() - heard < STALE_MS ? relay.bpm : null;
    const running = relay.running && bpm !== null;
    onState(running ? { bpm, running } : { bpm, running, beat: false });
  };
  const receive = (bytes: Uint8Array, at: number) => {
    relay.handle(bytes, at);
    if (bytes[0] !== 0xf8) return;
    heard = performance.now();
    const beat = relay.beatEdge;
    if (beat !== null) onState({ beat });
  };
  const stopNotes = synth.onMessage((bytes, at) => {
    if ((bytes[0] & 0xf0) !== 0x90 || !bytes[2]) return;
    const step = arpStep();
    if (step) relay.arpNote(at, step);
  });
  const timer = setInterval(show, SHOW_MS);
  const stopSource = ports.listen(sourceId, receive, onError);
  return {
    // Read as each note arrives.
    refresh: () => {},
    stop: () => {
      clearInterval(timer);
      stopNotes();
      stopSource();
    },
  };
}
