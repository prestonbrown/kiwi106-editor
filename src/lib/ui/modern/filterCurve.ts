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
