import { beforeEach, expect, it, vi } from 'vitest';
import { stepsFromNotes } from './notes';
import { fingerprint, keep, put, rearrange, recall, valuesFor } from './stepSettings';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
beforeEach(() => stored.clear());

it('gives a step its own value and the rest the sound\'s', () => {
  const all = put(put({}, 'vcfCutoff', [2, 3], 3000), 'portamentoRate', [3], 900);
  const own = (id: string) => (id === 'vcfCutoff' ? 1500 : 0);
  expect([...valuesFor(all, 3, own)].sort()).toEqual([['portamentoRate', 900], ['vcfCutoff', 3000]]);
  expect([...valuesFor(all, 0, own)].sort()).toEqual([['portamentoRate', 0], ['vcfCutoff', 1500]]);
});

it('drops a setting once no step uses it, and keeps zero as a value', () => {
  const one = put({}, 'vcfCutoff', [1], 0);
  expect(one.vcfCutoff[1]).toBe(0);
  expect(put(one, 'vcfCutoff', [1], null)).toEqual({});
});

it('moves values with their steps', () => {
  const all = put({}, 'vcfCutoff', [0], 7);
  expect(rearrange(all, (i) => (i < 4 ? 3 - i : null)).vcfCutoff.slice(0, 5)).toEqual([null, null, null, 7, null]);
});

it('is found again by the notes, not the name', () => {
  const a = stepsFromNotes([{ step: 0, note: 40, length: 2, level: 100, slide: false }], 4);
  const b = stepsFromNotes([{ step: 0, note: 40, length: 1, level: 100, slide: false }], 4);
  expect(fingerprint(a)).not.toBe(fingerprint(b));
  keep(fingerprint(a), put({}, 'vcfCutoff', [0], 5));
  expect(recall(fingerprint(a)).vcfCutoff[0]).toBe(5);
  expect(recall(fingerprint(b))).toEqual({});
  stored.set('kiwi106.stepSettings', '{broken');
  expect(recall(fingerprint(a))).toEqual({});
});

it('keeps one entry for a sequence being edited', () => {
  const row = put({}, 'vcfCutoff', [0], 5);
  keep('other', row);
  let last: string | null = null;
  for (let i = 0; i < 100; i++) {
    keep(`edit ${i}`, row, last);
    last = `edit ${i}`;
  }
  expect(recall('other')).toEqual(row);
  expect(recall('edit 98')).toEqual({});
  expect(recall('edit 99')).toEqual(row);
});
