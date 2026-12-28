import { describe, expect, it } from 'vitest';
import { parseEntry, parsePatchNumber } from './entry';
import { stepByKey } from '../steps';
import { History } from './history';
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
