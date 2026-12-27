// How long steps are: the synth's rates, in MIDI clock ticks.

import { clockByteToBpm, GLOBAL_PARAM_BY_ID } from './global';
import { getParam, PATCH_PARAM_BY_ID } from './patch';

export const TICKS_PER_BEAT = 24;

/** The lengths of a pair of steps for each CLOCK_DIVIDE choice. Swing makes the first longer. */
const PAIRS: readonly (readonly [number, number])[] = [
  [48, 48], [24, 24], [12, 12], [14, 10], [16, 8], [8, 8], [6, 6], [7, 5], [8, 4], [4, 4], [3, 3], [2, 2], [1, 1],
];
const pair = (rate: number) => PAIRS[rate] ?? PAIRS[0];

/** Ticks in the step at `index`, counted from the start. */
export const stepTicks = (rate: number, index: number): number => pair(rate)[index % 2];

/** Lining the arpeggiator up on the clock has only been tried down to this step, in ticks. */
const SHORTEST_ARP = 3;

/** Ticks in every step of an arpeggio; null where they are uneven, or shorter than SHORTEST_ARP. */
export function evenTicks(rate: number): number | null {
  const [a, b] = pair(rate);
  return a === b && a >= SHORTEST_ARP ? a : null;
}

/** Steps in a beat: a half where a step is two beats. */
export const stepsPerBeat = (rate: number): number => (2 * TICKS_PER_BEAT) / (pair(rate)[0] + pair(rate)[1]);

const PATCH_TEMPO = PATCH_PARAM_BY_ID.get('patchTempo')!;
const CLOCK_RATE = GLOBAL_PARAM_BY_ID.get('clockRate')!;

/** The sound's own tempo when it has one, else the synth's. */
export const tempoBpm = (patch: Uint8Array, globals: Uint8Array): number => clockByteToBpm(getParam(patch, PATCH_TEMPO) || getParam(globals, CLOCK_RATE));

export const stepMs = (rate: number, bpm: number, index: number): number => (stepTicks(rate, index) * 60000) / (bpm * TICKS_PER_BEAT);
