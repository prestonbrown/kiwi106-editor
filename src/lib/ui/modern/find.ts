// Search over the patch settings by name, with an optional value after it: "cutoff 1350".

import { PATCH_PARAMS, type ParamDef } from '../../protocol/patch';

/** Does nothing on the synth over MIDI, so it has no control to find. */
export const UNSHOWN: ReadonlySet<string> = new Set(['portamento']);

/** Other words people use for a section. */
const ALSO: Record<string, string> = {
  DCO: 'oscillator osc',
  VCF: 'filter low pass',
  VCA: 'amp volume',
  'ENV 1': 'envelope',
  'ENV 2': 'envelope',
};
/** Names spelled out where the panel prints a letter or an abbreviation. */
const SPELLED: Record<string, string> = {
  A: 'Attack',
  D: 'Decay',
  S: 'Sustain',
  R: 'Release',
};

export const settingName = (d: ParamDef) => SPELLED[d.label] ?? d.label;

const VALUE = /^[+-]?\d+(\.\d+)?%?$/;
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9%.+]+/).filter(Boolean);

const INDEX = PATCH_PARAMS.filter((p) => !UNSHOWN.has(p.id)).map((def) => ({
  def,
  name: words(settingName(def)),
  all: words(`${def.section} ${settingName(def)} ${def.id === 'hpf' ? 'high pass' : ''} ${ALSO[def.section] ?? ''}`),
}));

function search(terms: string[]): ParamDef[] {
  if (!terms.length) return [];
  return INDEX.filter((e) => terms.every((t) => e.all.some((w) => w.startsWith(t))))
    .map((e) => {
      // Whole words of the setting's own name count most, then the start of one.
      const score = terms.reduce((n, t) => n + (e.name.includes(t) ? 3 : e.name.some((w) => w.startsWith(t)) ? 2 : 0), 0);
      return { def: e.def, score: score - e.name.length / 10 };
    })
    .sort((a, b) => b.score - a.score)
    .map((e) => e.def);
}

/** Settings matching the query, best first, and the value typed after the name, if any. */
export function findSettings(query: string): { hits: ParamDef[]; value: string | null } {
  const terms = words(query);
  const hits = search(terms);
  const last = query.trim().split(/\s+/).at(-1)!;
  if (hits.length || terms.length < 2 || !VALUE.test(last)) return { hits, value: null };
  const before = query.trim().slice(0, -last.length);
  return { hits: search(words(before)), value: last };
}
