// Measurements on a block of audio samples (-1 to 1).

export const SILENCE_DB = -120;

export function levelDb(x: Float32Array): number {
  let mean = 0;
  for (const v of x) mean += v;
  mean /= x.length || 1;
  let sum = 0;
  for (const v of x) sum += (v - mean) ** 2;
  return Math.max(SILENCE_DB, 10 * Math.log10(sum / (x.length || 1) + 1e-12));
}

export function peak(x: Float32Array): number {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  return p;
}

const LONGEST_PITCH_WINDOW = 4096;
/** How periodic the block must be, 0-1, to be given a pitch. */
const CLARITY = 0.8;

/** Fundamental in Hz by normalized autocorrelation, or null when the block has no steady pitch. */
export function pitchHz(x: Float32Array, sampleRate: number, minHz = 40, maxHz = 2500): number | null {
  const n = Math.min(x.length, LONGEST_PITCH_WINDOW);
  const maxLag = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const start = x.length - n;
  const span = n - maxLag;
  const score = new Float32Array(maxLag + 1);
  for (let lag = minLag - 1; lag <= maxLag; lag++) {
    let cross = 0;
    let energy = 0;
    for (let i = start; i < start + span; i++) {
      cross += x[i] * x[i + lag];
      energy += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    score[lag] = energy > 0 ? (2 * cross) / energy : 0;
  }
  const peaks: number[] = [];
  for (let lag = minLag; lag < maxLag; lag++) {
    if (score[lag] > score[lag - 1] && score[lag] >= score[lag + 1] && score[lag] > 0) peaks.push(lag);
  }
  const best = Math.max(0, ...peaks.map((l) => score[l]));
  if (best < CLARITY) return null;
  // The first peak nearly as good as the best is the fundamental; later ones are its multiples.
  const lag = peaks.find((l) => score[l] >= 0.93 * best)!;
  const [a, b, c] = [score[lag - 1], score[lag], score[lag + 1]];
  const curve = a - 2 * b + c;
  return sampleRate / (lag + (curve === 0 ? 0 : (0.5 * (a - c)) / curve));
}

export function cents(hz: number, reference: number): number {
  return 1200 * Math.log2(hz / reference);
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Nearest note and how far off it is. A4 is 440 Hz. */
export function nearestNote(hz: number): { name: string; cents: number } {
  const n = 69 + 12 * Math.log2(hz / 440);
  const note = Math.round(n);
  return { name: `${NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`, cents: 100 * (n - note) };
}

/** Index of the first upward crossing through zero within `limit` samples, so a scope trace stands still. */
export function triggerIndex(x: Float32Array, limit: number): number {
  const arm = -0.25 * peak(x);
  let armed = false;
  for (let i = 0; i < limit; i++) {
    if (x[i] <= arm) armed = true;
    else if (armed && x[i] >= 0) return i;
  }
  return 0;
}
