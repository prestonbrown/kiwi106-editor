// The six-voice test: one note per voice with waveforms on, then with each filter whistling by itself.

import { newPatch, PATCH_PARAM_BY_ID, setParam } from '../protocol/patch';
import { cents } from './signal';

export const VOICES = 6;
export const TEST_NOTE = 57;

function testPatch(name: string, values: Record<string, number>): Uint8Array {
  const p = newPatch(name);
  const all = { env1Release: 60, env2Release: 60, vcaEnvSelect: 1, vcaLevel: 2600, seqTranspose: 12, ...values };
  for (const [id, v] of Object.entries(all)) setParam(p, PATCH_PARAM_BY_ID.get(id)!, v);
  return p;
}

export const WAVE_PATCH = testPatch('Voice test', { vcfCutoff: 3200 });
const WHISTLE = { dcoSaw: 0, vcfResonance: 4095, vcfKeyAmount: 4095, vcfCutoff: 1900 };
export const FILTER_PATCH = testPatch('Filter test', WHISTLE);
/** Mono modes sound voice 1 only, which is how it is told from the rest. */
export const VOICE_ONE_PATCH = testPatch('Voice 1 test', { ...WHISTLE, voiceMode: 4 });

export interface Reading {
  db: number;
  hz: number | null;
}

export type Fault = 'dead' | 'no-wave' | 'no-whistle' | 'quiet' | 'filter-off';

export interface VoiceResult {
  waveDb: number;
  filterDb: number;
  /** Filter tuning against the middle of the working voices. */
  filterCents: number | null;
  fault: Fault | null;
}

/** This far under the typical voice counts as silent. */
const SILENT_DB = 15;
const QUIET_DB = 3;
const FILTER_CENTS = 25;
/** A typical voice has to stand this far above the background for the test to mean anything. */
const HEARD_DB = 12;

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Null when the voices cannot be told from the background: nothing plugged in, or the volume is down. */
export function judge(wave: Reading[], filter: Reading[], backgroundDb: number): VoiceResult[] | null {
  // The third loudest, so that up to three dead voices do not drag down what counts as typical.
  const typical = (r: Reading[]) => r.map((x) => x.db).sort((a, b) => b - a)[2];
  const waveDb = typical(wave);
  const filterDb = typical(filter);
  if (Math.max(waveDb, filterDb) < backgroundDb + HEARD_DB) return null;

  const whistles = (r: Reading) => r.db > filterDb - SILENT_DB && r.db > backgroundDb + HEARD_DB / 2;
  const tuned = filter.filter((r) => whistles(r) && r.hz !== null).map((r) => Math.log2(r.hz!));
  const middle = tuned.length ? 2 ** median(tuned) : null;

  return wave.map((w, i) => {
    const f = filter[i];
    const hasWave = w.db > waveDb - SILENT_DB && w.db > backgroundDb + HEARD_DB / 2;
    const hasWhistle = whistles(f);
    const filterCents = hasWhistle && f.hz !== null && middle !== null ? cents(f.hz, middle) : null;
    let fault: Fault | null = null;
    if (!hasWave) fault = hasWhistle ? 'no-wave' : 'dead';
    else if (!hasWhistle) fault = 'no-whistle';
    else if (w.db < waveDb - QUIET_DB) fault = 'quiet';
    else if (filterCents !== null && Math.abs(filterCents) > FILTER_CENTS) fault = 'filter-off';
    return { waveDb: w.db, filterDb: f.db, filterCents, fault };
  });
}

/** Trimmers on the Juno-106 module board, voice 1 to 6. Upgrade manual v207, pages 37-38. */
export const TRIM = {
  resonance: [26, 21, 16, 11, 6, 1],
  gain: [27, 22, 17, 12, 7, 2],
  width: [28, 23, 18, 13, 8, 3],
  frequency: [29, 24, 19, 14, 9, 4],
} as const;

export interface CalibrationStep {
  id: string;
  title: string;
  /** Test-mode key that selects the sound. */
  bank: number;
  key: string;
  trim: readonly number[];
  /** Pitch to tune to, or null when the voltage at a test point is what counts. */
  hz: number | null;
  /** What a scope probe should show, for the steps set by voltage. */
  probe?: string;
}

export const CALIBRATION: readonly CalibrationStep[] = [
  { id: 'resonance', title: 'VCF RESONANCE', bank: 3, key: 'C4', trim: TRIM.resonance, hz: null, probe: '4.8 V p-p at TP19 (voice 1) to TP14 (voice 6)' },
  { id: 'gain', title: 'VCA GAIN', bank: 3, key: 'C4', trim: TRIM.gain, hz: null, probe: '6 V p-p at TP8 (voice 1) to TP13 (voice 6)' },
  { id: 'frequency', title: 'VCF FREQ', bank: 4, key: 'C4', trim: TRIM.frequency, hz: 248 },
  { id: 'width', title: 'VCF WIDTH', bank: 4, key: 'C6', trim: TRIM.width, hz: 992 },
];

/** A match this close, with every other voice at least twice as far off and MIN_APART away, is voice 1. */
const SAME_CENTS = 15;
const MIN_APART = 25;

/** Which of six filter readings is voice 1, given a reading of voice 1 by itself. Null when it could be several. */
export function findVoiceOne(filter: Reading[], one: Reading, backgroundDb: number): number | null {
  const heard = (r: Reading) => r.db > backgroundDb + HEARD_DB && r.hz !== null;
  if (!heard(one)) {
    const silent = filter.flatMap((r, i) => (heard(r) ? [] : [i]));
    return silent.length === 1 ? silent[0] : null;
  }
  const near = filter
    .flatMap((r, i) => (heard(r) ? [{ i, off: Math.abs(cents(r.hz!, one.hz!)) }] : []))
    .sort((a, b) => a.off - b.off);
  if (!near.length || near[0].off > SAME_CENTS) return null;
  return near.length > 1 && near[1].off < Math.max(MIN_APART, 2 * near[0].off) ? null : near[0].i;
}

export interface VoiceReport {
  voices: VoiceResult[];
  /** False when voice 1 could not be picked out: `voices` is then in playing order from an unknown start. */
  numbered: boolean;
}

export type Phase = 'waveform' | 'filter' | 'voice 1';

export interface TestRig {
  background(): Reading;
  load(patch: Uint8Array): Promise<void>;
  play(): Promise<Reading>;
  progress(phase: Phase, count: number): void;
}

/**
 * Six notes per sound. The synth gives each note the next voice and nothing starts that count over, so the
 * two rounds of six line up with each other but begin at an unknown voice.
 */
export async function testVoices(rig: TestRig): Promise<VoiceReport | null> {
  const round = async (patch: Uint8Array, phase: Phase, notes: number) => {
    await rig.load(patch);
    const out: Reading[] = [];
    for (let i = 0; i < notes; i++) {
      rig.progress(phase, i + 1);
      out.push(await rig.play());
    }
    return out;
  };
  const background = rig.background().db;
  const wave = await round(WAVE_PATCH, 'waveform', VOICES);
  const filter = await round(FILTER_PATCH, 'filter', VOICES);
  const [one] = await round(VOICE_ONE_PATCH, 'voice 1', 1);
  const voices = judge(wave, filter, background);
  if (!voices) return null;
  const first = findVoiceOne(filter, one, background);
  return { voices: [...voices.slice(first ?? 0), ...voices.slice(0, first ?? 0)], numbered: first !== null };
}

/** What to do about a fault. `voice` is null when its number is not known. */
export function advice(fault: Fault, voice: number | null): string {
  const vr = (...sets: (readonly number[])[]) => (voice === null ? 'its trimmer' : sets.map((t) => `VR${t[voice]}`).join(' and '));
  switch (fault) {
    case 'dead':
      return 'Silent. Suspect its 80017A filter/amp chip.';
    case 'no-wave':
      return 'Filter works, no waveform. Suspect the MC5534A wave chip.';
    case 'no-whistle':
      return `Filter will not whistle. Try ${vr(TRIM.resonance)}, then suspect the 80017A.`;
    case 'quiet':
      return `Quieter than the others. Adjust ${vr(TRIM.gain)}.`;
    case 'filter-off':
      return `Filter out of tune. Adjust ${vr(TRIM.frequency, TRIM.width)}.`;
  }
}
