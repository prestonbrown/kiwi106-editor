// Shape of a four-pole resonant low pass, for the filter drawing. A picture of the settings:
// the synth's cutoff is not calibrated here, so it carries no frequencies.

const OSCILLATES_AT = 4;
/** Stops the peak short of infinity at full resonance. */
const TOP_FEEDBACK = 0.97;

/** Level in dB at `ratio` times the cutoff, for a resonance of 0 to 1. */
export function resonantLowPass(ratio: number, resonance: number): number {
  const k = resonance * OSCILLATES_AT * TOP_FEEDBACK;
  const x2 = ratio * ratio;
  // (1 + jx)^4 + k
  const re = 1 - 6 * x2 + x2 * x2 + k;
  const im = 4 * ratio * (1 - x2);
  return -10 * Math.log10(re * re + im * im);
}

/** Octaves across the drawing, and its level range in dB. Drawing choices, not measurements. */
const OCTAVES = 10;
const TOP_DB = 24;
const FLOOR_DB = -36;
const POINTS = 144;

/** How far under the box the curve runs, so that its floor is out of sight. */
const BELOW = 8;

/** Points of the filter's curve in a box, left to right, for a cutoff and resonance of 0 to 1. */
export function filterCurve(cutoff: number, resonance: number, w: number, h: number): { x: number; y: number }[] {
  return Array.from({ length: POINTS + 1 }, (_, i) => {
    const db = resonantLowPass(2 ** ((i / POINTS - cutoff) * OCTAVES), resonance);
    const y = ((TOP_DB - Math.min(TOP_DB, db)) / (TOP_DB - FLOOR_DB)) * h;
    return { x: (i / POINTS) * w, y: Math.min(h + BELOW, y) };
  });
}
