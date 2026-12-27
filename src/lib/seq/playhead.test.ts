import { beforeEach, describe, expect, it } from 'vitest';
import { type Note, stepsFromNotes } from './notes';
import { stepMs } from '../protocol/timing';
import { Playhead } from './playhead';

const STEP = 100;
const seq = (...keys: number[]) => stepsFromNotes(keys.flatMap((note, step): Note[] => (note ? [{ step, note, length: 1, level: 100, slide: false }] : [])), keys.length);
let steps = seq(40, 42, 0, 45);
let head: Playhead;
beforeEach(() => {
  steps = seq(40, 42, 0, 45);
  head = new Playhead(() => steps, () => STEP);
});
const at = (t: number) => head.at(t)?.step ?? null;

describe('Playhead', () => {
  it('knows the place from the first note after a start, and counts through a rest', () => {
    head.start();
    expect(at(0)).toBeNull();
    head.heard(40, 1000);
    expect([at(1000), at(1099), at(1100), at(1250), at(1310), at(1400)]).toEqual([0, 0, 1, 2, 3, 0]);
  });

  it('follows the synth when it runs a little fast or slow', () => {
    head.start();
    [40, 42, 45, 40].forEach((n, i) => head.heard(n, 1000 + [0, 90, 280, 370][i]));
    expect(at(375)).not.toBeNull();
    expect([at(371 + 1000), at(1472)]).toEqual([0, 1]);
  });

  it('takes a chord as one step', () => {
    steps = stepsFromNotes([{ step: 0, note: 40, length: 1, level: 100, slide: false }, { step: 0, note: 47, length: 1, level: 100, slide: false }, { step: 1, note: 47, length: 1, level: 100, slide: false }], 2);
    head.start();
    head.heard(40, 1000);
    head.heard(47, 1003);
    expect(at(1050)).toBe(0);
    head.heard(47, 1100);
    expect(at(1150)).toBe(1);
  });

  it('finds its place when it joins in the middle', () => {
    steps = seq(40, 40, 43, 40, 45);
    head.heard(40, 0);
    expect(at(1)).toBeNull();
    head.heard(45, 100);
    expect(at(101)).toBe(4);
    head.heard(40, 200);
    expect(at(201)).toBe(0);
  });

  it('settles on a place in a sequence that repeats itself', () => {
    steps = seq(40, 40, 40, 40);
    for (let i = 0; i < 12; i++) head.heard(40, i * STEP);
    expect(at(1101)).not.toBeNull();
  });

  it('gives up once the synth has been quiet for a whole loop', () => {
    head.start();
    head.heard(40, 0);
    expect(at(399)).toBe(3);
    expect(at(501)).toBeNull();
  });

  it('keeps its place through a few keys played over it', () => {
    head.start();
    head.heard(40, 0);
    head.heard(77, 50);
    head.heard(78, 120);
    expect(at(150)).toBe(1);
  });

  it('looks again once nothing fits any more', () => {
    head.start();
    head.heard(40, 0);
    for (const t of [100, 500, 900, 1300]) head.heard(45, t);
    expect(at(1350)).toBe(3);
  });
});

it('reckons step lengths, with swing', () => {
  expect(stepMs(6, 120, 0)).toBe(125);
  expect([stepMs(8, 125, 0), stepMs(8, 125, 1)]).toEqual([160, 80]);
});
