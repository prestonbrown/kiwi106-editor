// How much of the synth's 61 keys fits on the screen, and where the visible part starts.

const LOWEST = 36;
const OCTAVES = 5;
const WHITES_PER_OCTAVE = 7;

export interface KeyRange {
  lowNote: number;
  keys: number;
  /** Octaves the visible part can still move down and up. */
  below: number;
  above: number;
}

/** Whole octaves C to C, each white key at least `minWhite` px wide. `octave` counts up from the lowest C and is held to what fits. */
export function keyRange(width: number, minWhite: number, octave: number): KeyRange {
  const fits = Math.floor((width / minWhite - 1) / WHITES_PER_OCTAVE);
  const shown = Math.max(1, Math.min(OCTAVES, fits));
  const below = Math.max(0, Math.min(OCTAVES - shown, octave));
  return { lowNote: LOWEST + 12 * below, keys: 12 * shown + 1, below, above: OCTAVES - shown - below };
}
