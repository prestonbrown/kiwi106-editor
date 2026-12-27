// Settings that change from step to step while a sequence plays. The synth cannot store them: the editor sends
// each one just before its step, so they last only while the editor runs.

import { MAX_STEPS, type SeqStep } from '../protocol/sequence';

/** Values by step for each setting; null leaves the sound's own value. */
export type StepSettings = Readonly<Record<string, readonly (number | null)[]>>;

export const STEP_SETTINGS = [
  { id: 'vcfCutoff', label: 'Cutoff' },
  { id: 'vcfResonance', label: 'Resonance' },
  { id: 'vcaLevel', label: 'Volume' },
  { id: 'vcfEnvAmount', label: 'Filter env' },
  { id: 'portamentoRate', label: 'Glide' },
  { id: 'env1Attack', label: 'Env 1 attack' },
  { id: 'env1Decay', label: 'Env 1 decay' },
  { id: 'env1Sustain', label: 'Env 1 sustain' },
  { id: 'env1Release', label: 'Env 1 release' },
  { id: 'env2Attack', label: 'Env 2 attack' },
  { id: 'env2Decay', label: 'Env 2 decay' },
  { id: 'env2Sustain', label: 'Env 2 sustain' },
  { id: 'env2Release', label: 'Env 2 release' },
  { id: 'pwmAmount', label: 'Pulse width' },
  { id: 'dcoLfoAmount', label: 'Vibrato' },
  { id: 'subLevel', label: 'Sub' },
  { id: 'noiseLevel', label: 'Noise' },
] as const;

const blank = (): (number | null)[] => Array(MAX_STEPS).fill(null);

/** Sets one setting on some steps; null gives them back to the sound. A setting with no steps left goes. */
export function put(all: StepSettings, id: string, steps: Iterable<number>, value: number | null): StepSettings {
  const row = [...(all[id] ?? blank())];
  for (const s of steps) row[s] = value;
  const { [id]: _, ...rest } = all;
  return row.some((v) => v !== null) ? { ...rest, [id]: row } : rest;
}

export const usedSettings = (all: StepSettings) => Object.keys(all);

/** What each used setting has to be for a step, given the sound's own values. */
export function valuesFor(all: StepSettings, step: number, own: (id: string) => number): Map<string, number> {
  return new Map(Object.entries(all).map(([id, row]) => [id, row[step] ?? own(id)]));
}

/** Moves the values along with an edit of the whole sequence: `from(step)` is the step a value comes from. */
export function rearrange(all: StepSettings, from: (step: number) => number | null): StepSettings {
  return Object.fromEntries(
    Object.entries(all).map(([id, row]) => [id, row.map((_, i) => { const f = from(i); return f === null ? null : (row[f] ?? null); })]),
  );
}

// ---- Kept in the browser --------------------------------------------------------------------

const KEY = 'kiwi106.stepSettings';
const KEPT = 60;
type Kept = [fingerprint: string, settings: StepSettings][];

/** Tells one sequence from another by its notes, since names repeat. */
export function fingerprint(steps: readonly SeqStep[]): string {
  let h = 0x811c9dc5;
  for (const s of steps)
    for (let v = 0; v < s.notes.length; v++)
      for (const b of [s.notes[v], s.ties[v] ? 1 : 0, s.notes[v] ? s.levels[v] : 0]) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return `${steps.length}-${h.toString(16)}`;
}

function readKept(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

export const recall = (key: string): StepSettings => readKept().find(([k]) => k === key)?.[1] ?? {};

/** `instead` is the key of an earlier state of the same sequence, which goes. */
export function keep(key: string, settings: StepSettings, instead?: string | null): void {
  const rest = readKept().filter(([k]) => k !== key && k !== instead);
  const kept: Kept = usedSettings(settings).length ? [[key, settings], ...rest] : rest;
  localStorage.setItem(KEY, JSON.stringify(kept.slice(0, KEPT)));
}
