import { describe, expect, it } from 'vitest';
import { bendPoint, changedStages, envelopePoints, grab, moveEnvelope, readEnvelope } from './envelope';
import { parseEntry, parsePatchNumber } from './entry';
import { dragBy, stepByKey, stepByWheel } from '../steps';
import { resonantLowPass } from './filterCurve';
import { findSettings } from './find';
import { History } from './history';
import { routes } from './routes';
import { PATCH_PARAM_BY_ID } from '../../protocol/patch';
import { clockByteToBpm } from '../../protocol/global';

describe('typing a value', () => {
  it.each([
    ['2048', 2048],
    [' 7 ', 7],
    ['0', 0],
    ['9999', 4095],
    ['50%', 2048],
    ['100 %', 4095],
    ['12.6', 13],
  ])('reads %j as %i', (text, want) => {
    expect(parseEntry(text, 4095)).toBe(want);
  });

  it.each(['', '  ', 'abc', '12abc', '-5', '1e3', '%'])('refuses %j', (text) => {
    expect(parseEntry(text, 4095)).toBeNull();
  });

  it('reads a tempo as BPM and takes the closest one the synth has', () => {
    expect(parseEntry('120', 255, clockByteToBpm)).toBe(115);
    expect(parseEntry('300', 255, clockByteToBpm)).toBe(255);
    // Above 220 BPM the synth moves in steps of 2: 220, 222, 224.
    expect(parseEntry('224', 255, clockByteToBpm)).toBe(217);
    expect(parseEntry('1000', 255, clockByteToBpm)).toBe(255);
  });

  it('reads a transpose as signed semitones', () => {
    const semitones = (v: number) => v - 12;
    expect(parseEntry('-12', 36, semitones)).toBe(0);
    expect(parseEntry('+7', 36, semitones)).toBe(19);
    expect(parseEntry('0', 36, semitones)).toBe(12);
  });
});

describe('typing a patch number', () => {
  it.each([
    ['111', 0],
    ['1-1-8', 7],
    ['1 2 1', 8],
    ['2.1.1', 64],
    ['888', 511],
  ])('reads %j as slot %i', (text, want) => {
    expect(parsePatchNumber(text)).toBe(want);
  });

  it.each(['', '11', '1111', '019', '191', 'abc'])('refuses %j', (text) => {
    expect(parsePatchNumber(text)).toBeNull();
  });
});

describe('stepping a value', () => {
  const key = (k: string, shiftKey = false) => ({ key: k, shiftKey });

  it('moves a fader by 16, or by 1 with Shift, and stops at the ends', () => {
    expect(stepByKey(key('ArrowUp'), 100, 4095)).toBe(116);
    expect(stepByKey(key('ArrowDown', true), 100, 4095)).toBe(99);
    expect(stepByKey(key('ArrowDown'), 5, 4095)).toBe(0);
    expect(stepByKey(key('PageUp'), 4000, 4095)).toBe(4095);
    expect(stepByKey(key('x'), 5, 4095)).toBeNull();
  });

  it('turns the wheel up for more, also when Shift makes the browser scroll sideways', () => {
    expect(stepByWheel({ deltaX: 0, deltaY: -100, shiftKey: false }, 100, 4095)).toBe(148);
    expect(stepByWheel({ deltaX: -100, deltaY: 0, shiftKey: true }, 100, 4095)).toBe(101);
    expect(stepByWheel({ deltaX: 100, deltaY: 0, shiftKey: true }, 100, 4095)).toBe(99);
  });

  it('drags the full travel over the full range, and a tenth of it when fine', () => {
    expect(dragBy(1000, 50, 100, 4000, false)).toBe(3000);
    expect(dragBy(1000, 50, 100, 4000, true)).toBe(1200);
    expect(dragBy(1000, -10, 100, 4000, false)).toBe(600);
  });
});

describe('envelope curve', () => {
  const MAX = 4095;
  const env = { a: 1000, d: 2000, s: 3000, r: 500 };

  it('starts and ends silent, peaks after the attack and holds the sustain level', () => {
    const p = envelopePoints({ a: 0, d: 0, s: MAX, r: MAX }, 300, 100);
    expect(p.start).toEqual({ x: 0, y: 100 });
    expect(p.peak).toEqual({ x: 0, y: 0 });
    expect(p.sustain.y).toBe(0);
    expect(p.hold.y).toBe(0);
    expect(p.end).toEqual({ x: 300, y: 100 });
  });

  it('never runs backward, even at the longest times', () => {
    const p = envelopePoints({ a: MAX, d: MAX, s: 0, r: 0 }, 300, 100);
    const xs = [p.start, p.peak, p.sustain, p.hold, p.end].map((q) => q.x);
    expect(xs).toEqual([...xs].sort((m, n) => m - n));
  });

  it.each(['attack', 'decay', 'release'] as const)('keeps the %s handle under the pointer', (handle) => {
    const point = { attack: 'peak', decay: 'sustain', release: 'end' } as const;
    const before = envelopePoints(env, 300, 100)[point[handle]];
    const after = envelopePoints(readEnvelope(moveEnvelope(grab(env), handle, 12, 0, 300, 100, false)), 300, 100)[point[handle]];
    expect(after.x - before.x).toBeCloseTo(12, 0);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('sets decay and sustain together from one handle, and nothing else', () => {
    const next = readEnvelope(moveEnvelope(grab(env), 'decay', 10, 20, 300, 100, false));
    expect(next.d).toBeGreaterThan(env.d);
    expect(next.s).toBe(3000 - 819);
    expect([next.a, next.r]).toEqual([env.a, env.r]);
  });

  it('moves ten times less when fine', () => {
    const next = readEnvelope(moveEnvelope(grab(env), 'decay', 0, 20, 300, 100, true));
    expect(next.s).toBe(3000 - 82);
  });

  it('comes back when the pointer does, after overshooting an end', () => {
    const out = moveEnvelope(grab(env), 'decay', 0, -400, 300, 100, false);
    expect(readEnvelope(out).s).toBe(MAX);
    expect(readEnvelope(moveEnvelope(out, 'decay', 0, 400, 300, 100, false)).s).toBe(3000);
  });

  it('bends a segment without leaving its two ends', () => {
    const c = bendPoint({ x: 0, y: 0 }, { x: 10, y: 50 });
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x).toBeLessThanOrEqual(10);
    expect(c.y).toBeGreaterThan(25);
    expect(c.y).toBeLessThanOrEqual(50);
  });
});

describe('filter curve', () => {
  it('passes below the cutoff and falls above it', () => {
    expect(resonantLowPass(0.01, 0)).toBeCloseTo(0, 1);
    expect(resonantLowPass(2, 0)).toBeLessThan(resonantLowPass(1, 0));
    expect(resonantLowPass(8, 0)).toBeLessThan(-60);
  });

  it('peaks at the cutoff as resonance rises', () => {
    expect(resonantLowPass(1, 0.9)).toBeGreaterThan(resonantLowPass(0.05, 0.9));
    expect(resonantLowPass(1, 0.9)).toBeGreaterThan(resonantLowPass(1, 0.5));
  });
});

describe('finding a setting', () => {
  const first = (q: string) => findSettings(q).hits[0]?.id;

  it.each([
    ['cutoff', 'vcfCutoff'],
    ['vcf env', 'vcfEnvAmount'],
    ['env 2 release', 'env2Release'],
    ['ENV-1 attack', 'env1Attack'],
    ['res', 'vcfResonance'],
    ['lfo 2 rate', 'lfo2Rate'],
    ['sub', 'subLevel'],
    ['chorus', 'chorus'],
    ['filter cutoff', 'vcfCutoff'],
  ])('finds %j', (q, id) => {
    expect(first(q)).toBe(id);
  });

  it('reads a value after the name', () => {
    const r = findSettings('cutoff 1350');
    expect(r.hits[0].id).toBe('vcfCutoff');
    expect(r.value).toBe('1350');
  });

  it('keeps a number that is part of the name', () => {
    expect(findSettings('lfo 2').value).toBeNull();
    expect(findSettings('lfo 2').hits.every((d) => d.id.includes('2') || /2/.test(d.section))).toBe(true);
    expect(findSettings('lfo 2 rate 900')).toMatchObject({ value: '900' });
  });

  it('finds nothing for nonsense, and nothing for an empty box', () => {
    expect(findSettings('zzz').hits).toEqual([]);
    expect(findSettings('  ').hits).toEqual([]);
  });
});

describe('undo history', () => {
  const change = (id: string, before: number, after: number) => [{ id, before, after }];

  it('walks back and forth through steps', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0);
    h.record(change('b', 5, 6), 'b', 10);
    expect(h.undo()).toEqual([['b', 5]]);
    expect(h.undo()).toEqual([['a', 1]]);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toEqual([['a', 2]]);
    expect(h.redo()).toEqual([['b', 6]]);
    expect(h.redo()).toBeNull();
  });

  it('makes one step of quick changes to one control, and two of slow ones', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0);
    h.record(change('a', 2, 3), 'a', 200);
    h.record(change('a', 3, 9), 'a', 5000);
    expect(h.undo()).toEqual([['a', 3]]);
    expect(h.undo()).toEqual([['a', 1]]);
  });

  it('keeps a long drag in one step, however slowly it moves', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0, 1);
    h.record(change('a', 2, 3), 'a', 60_000, 1);
    expect(h.undo()).toEqual([['a', 1]]);
    expect(h.canUndo).toBe(false);
  });

  it('makes steps you can walk back when two fingers move two faders at once', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0, 1);
    h.record(change('b', 10, 11), 'b', 5, 2);
    for (let i = 0; i < 20; i++) {
      h.record(change('a', 2 + i, 3 + i), 'a', 10 + i, 1);
      h.record(change('b', 11 + i, 12 + i), 'b', 10 + i, 2);
    }
    const now: Record<string, number> = { a: 22, b: 31 };
    let steps = 0;
    for (let s = h.undo(); s; s = h.undo(), steps++) for (const [id, v] of s) now[id] = v;
    expect(now).toEqual({ a: 1, b: 10 });
    expect(steps).toBe(2);
  });

  it('starts a new step when a drag goes on after an undo', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0);
    h.record(change('b', 5, 6), 'b', 5000);
    h.undo();
    h.record(change('b', 5, 7), 'b', 5001, 2);
    expect(h.undo()).toEqual([['b', 5]]);
    expect(h.undo()).toEqual([['a', 1]]);
  });

  it('drops the redo steps after a new change, and does not join it to an undone one', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0);
    h.record(change('a', 2, 3), 'a', 5000);
    h.undo();
    h.record(change('a', 2, 7), 'a', 5001);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toEqual([['a', 2]]);
    expect(h.undo()).toEqual([['a', 1]]);
  });

  it('forgets a change that ends where it began', () => {
    const h = new History();
    h.record(change('a', 1, 2), 'a', 0);
    h.record(change('a', 2, 1), 'a', 100);
    expect(h.canUndo).toBe(false);
  });
});

describe('what an LFO or envelope drives', () => {
  const at = (set: Record<string, number>) => {
    for (const id of Object.keys(set)) if (!PATCH_PARAM_BY_ID.has(id)) throw new Error(`no parameter ${id}`);
    return (id: string) => set[id] ?? 0;
  };

  it('names only destinations with some amount set, for the one selected', () => {
    const get = at({ dcoLfoAmount: 10, vcfLfoAmount: 10, vcfLfoSelect: 1, vcaLfoAmount: 0 });
    expect(routes(get, 'lfo', 1)).toEqual(['DCO']);
    expect(routes(get, 'lfo', 2)).toEqual(['VCF']);
  });

  it('counts the envelope that opens the VCA, unless the gate does', () => {
    expect(routes(at({ vcaEnvSelect: 1 }), 'env', 2)).toEqual(['VCA']);
    expect(routes(at({ vcaEnvSelect: 1 }), 'env', 1)).toEqual([]);
    expect(routes(at({ vcaEnvSelect: 1, vcaGate: 1 }), 'env', 2)).toEqual([]);
  });

  it('follows the pulse width source', () => {
    expect(routes(at({ pwmSource: 2, pwmAmount: 5 }), 'lfo', 2)).toEqual(['PWM']);
    expect(routes(at({ pwmSource: 3, pwmAmount: 5, vcaGate: 1 }), 'env', 1)).toEqual(['PWM']);
    expect(routes(at({ pwmSource: 0, pwmAmount: 5 }), 'lfo', 1)).toEqual([]);
  });
});

describe('dragging the envelope drawing', () => {
  const env = { a: 1000, d: 2000, s: 3000, r: 500 };

  it.each([
    ['attack', 12, 7, ['a']],
    ['release', 12, 7, ['r']],
    ['decay', 12, 0, ['d']],
    ['decay', 0, 7, ['s']],
  ] as const)('the %s handle moved by %i, %i sets only %j', (handle, dx, dy, keys) => {
    const before = grab(env);
    expect(Object.keys(changedStages(before, moveEnvelope(before, handle, dx, dy, 300, 100, false)))).toEqual(keys);
  });
});
