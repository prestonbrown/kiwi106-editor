import { describe, expect, it } from 'vitest';
import { MAX_STEPS } from '../protocol/sequence';
import { change, changedSteps, countPerStep, double, move, type Note, notesFromSteps, place, resize, reverse, setLevel, stepsFromNotes } from './notes';

const n = (step: number, note: number, length = 1, more: Partial<Note> = {}): Note => ({ step, note, length, level: 100, slide: false, ...more });
const roundTrip = (notes: Note[], length: number) => notesFromSteps(stepsFromNotes(notes, length));

describe('notes and steps', () => {
  it('writes a long note as one attack and ties on the same voice', () => {
    const steps = stepsFromNotes([n(1, 60, 3)], 5);
    expect(steps.map((s) => s.notes[0])).toEqual([0, 60, 60, 60, 0]);
    expect(steps.map((s) => s.ties[0])).toEqual([true, false, true, true, true]);
  });

  it('reads a voice left at zero without its tie as sounding on', () => {
    const steps = stepsFromNotes([n(0, 60), n(4, 62)], 6);
    for (const i of [1, 2]) steps[i].ties[0] = false;
    expect(notesFromSteps(steps)).toEqual([n(0, 60, 3), n(4, 62)]);
    // Nothing has sounded yet, so there is nothing to hold.
    const silent = stepsFromNotes([n(2, 60)], 3);
    silent[0].ties[0] = silent[1].ties[0] = false;
    expect(notesFromSteps(silent)).toEqual([n(2, 60)]);
  });

  it('keeps overlapping notes, levels and repeated keys through a round trip', () => {
    const notes = [n(0, 40, 4, { level: 90 }), n(0, 52, 2), n(1, 47, 5), n(2, 52, 1, { level: 3 }), n(3, 52), n(7, 96)];
    expect(roundTrip(notes, 8)).toEqual(notes);
  });

  it('holds six notes that start at different times', () => {
    const notes = [n(0, 40, 6), n(1, 41, 5), n(2, 42, 1), n(3, 43, 3), n(3, 44, 3), n(3, 45, 3), n(4, 46, 2)];
    expect(roundTrip(notes, 6)).toEqual(notes);
  });

  it('puts a slide in the voice of the note it leaves', () => {
    const notes = [n(0, 40, 4), n(0, 52, 2), n(2, 55, 2, { slide: true })];
    const steps = stepsFromNotes(notes, 4);
    expect(steps[2].notes[1]).toBe(55);
    expect(steps[2].ties[1]).toBe(true);
    expect(roundTrip(notes, 4)).toEqual(notes);
  });

  it('cuts notes at the end of the sequence', () => {
    expect(roundTrip([n(2, 60, 4), n(5, 61)], 4)).toEqual([n(2, 60, 2)]);
  });
});

describe('edits', () => {
  it('refuses a seventh note on a step and takes it once there is room', () => {
    const six = [40, 41, 42, 43, 44, 45].map((k) => n(2, k, 2));
    expect(place(six, [n(3, 50)])).toBeNull();
    expect(place(six, [n(4, 50)])).toHaveLength(7);
  });

  it('shortens or removes an older note on the same key', () => {
    expect(place([n(0, 60, 4)], [n(2, 60)])).toEqual([n(0, 60, 2), n(2, 60)]);
    expect(place([n(2, 60), n(2, 61)], [n(1, 60, 3)])).toEqual([n(1, 60, 3), n(2, 61)]);
    expect(place([n(0, 60, 2)], [n(2, 60)])).toEqual([n(0, 60, 2), n(2, 60)]);
  });

  it('moves only the chosen notes and stops at the edges of the synth', () => {
    const a = n(0, 60);
    const b = n(1, 32);
    expect(move([a, b], new Set([a]), 2, -5)!.notes).toEqual([b, n(2, 55)]);
    expect(move([a, b], new Set([b]), 0, -1)).toBeNull();
    expect(move([a, b], new Set([a]), -1, 0)).toBeNull();
    expect(move([a], new Set([a]), MAX_STEPS - 1, 36)!.notes).toEqual([n(123, 96)]);
    expect(move([a], new Set([a]), MAX_STEPS, 0)).toBeNull();
  });

  it('moves neighbors on one key together without them cutting each other', () => {
    const run = [n(0, 60), n(1, 60), n(2, 60)];
    expect(move(run, new Set(run), 1, 0)!.notes).toEqual([n(1, 60), n(2, 60), n(3, 60)]);
  });

  it('keeps lengths and levels in range and reports what changed', () => {
    const a = n(0, 60, 2);
    expect(resize([a], new Set([a]), -5)!.changed).toEqual([n(0, 60, 1)]);
    expect(setLevel([a], new Set([a]), 0)!.notes[0].level).toBe(1);
    expect(setLevel([a], new Set([a]), 900)!.notes[0].level).toBe(127);
    expect(change([a], new Set(), (x) => ({ ...x, note: 0 }))!.notes).toEqual([a]);
  });

  it('keeps repeated notes apart when they are all made longer', () => {
    const run = [n(0, 60), n(1, 60), n(4, 60)];
    expect(resize(run, new Set(run), 2)!.notes).toEqual([n(0, 60), n(1, 60, 3), n(4, 60, 3)]);
  });

  it('doubles up to the limit', () => {
    expect(double([n(0, 60), n(3, 62, 4)], 4)).toEqual([n(0, 60), n(3, 62), n(4, 60), n(7, 62)]);
    expect(double([], 62)).toEqual([]);
    expect(double([], 63)).toBeNull();
  });

  it('reverses so each note ends where it began', () => {
    expect(reverse([n(0, 60, 3), n(3, 62, 1, { slide: true })], 4)).toEqual([n(0, 62), n(1, 60, 3)]);
  });
});

it('counts notes per step and finds the steps to send', () => {
  const notes = [n(0, 60, 2), n(1, 64)];
  expect(countPerStep(notes, 3)).toEqual([1, 2, 0]);
  const before = stepsFromNotes(notes, 4);
  expect(changedSteps(before, stepsFromNotes([...notes, n(3, 50)], 4))).toEqual([3]);
  expect(changedSteps(before, stepsFromNotes([n(0, 60), n(1, 64)], 4))).toEqual([1]);
  expect(changedSteps(before.slice(0, 2), before)).toEqual([2, 3]);
});
