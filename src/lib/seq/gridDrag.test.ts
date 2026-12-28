import { describe, expect, it } from 'vitest';
import { MAX_STEPS, NOTE_MAX, NOTE_MIN } from '../protocol/sequence';
import { boxed, draw, dragTo, grab, isTap, type NoteDrag, squareAt, tappedAway } from './gridDrag';
import type { Note } from './notes';

const n = (step: number, note: number, length = 1, level = 100): Note => ({ step, note, length, level, slide: false });
const sq = (step: number, note: number) => ({ step, note });
const held = (notes: Note[], hit: Note, onEnd = false, chosen: Note[] = []): NoteDrag => grab(notes, new Set(chosen), hit, sq(hit.step, hit.note), onEnd, true);

describe('where the pointer is', () => {
  const grid = { stepPx: 20, rowPx: 10, steps: 32 };

  it('stays on the grid past any edge', () => {
    expect(squareAt(-50, -50, grid)).toEqual(sq(0, NOTE_MAX));
    expect(squareAt(9999, 9999, grid)).toEqual(sq(31, NOTE_MIN));
  });

});

describe('moving notes', () => {
  const low = n(2, NOTE_MIN + 2);
  const high = n(5, NOTE_MAX - 2, 2);
  const notes = [low, high];
  const drag = held(notes, low, false, notes);
  const moved = (to: { step: number; note: number }) => dragTo(drag, to)!.edited.map((x) => [x.step, x.note]);

  it('takes the chosen notes together and stops them at the start and the bottom', () => {
    expect(moved(sq(low.step - 9, low.note - 9))).toEqual([[0, NOTE_MIN], [3, NOTE_MAX - 4]]);
  });

  it('stops them at the last step and the top', () => {
    expect(moved(sq(MAX_STEPS + 9, low.note + 9))).toEqual([[MAX_STEPS - 5, NOTE_MIN + 4], [MAX_STEPS - 2, NOTE_MAX]]);
  });

  it('takes a note that is not chosen alone', () => {
    expect(dragTo(held(notes, low, false, [high]), sq(3, low.note))!.notes).toEqual([{ ...low, step: 3 }, high]);
  });

});

describe('stretching a note', () => {
  const note = n(MAX_STEPS - 4, 50, 2);

  it('ends at the last step when dragged past it', () => {
    const out = dragTo(held([note], note, true), sq(MAX_STEPS + 20, 50))!;
    expect(out.notes).toEqual([{ ...note, length: 4 }]);
  });

  it('keeps one step when dragged back past its start', () => {
    expect(dragTo(held([note], note, true), sq(0, 50))!.edited).toEqual([{ ...note, length: 1 }]);
  });

});

describe('drawing a note', () => {
  it('does not run past the last step', () => {
    expect(draw([], sq(MAX_STEPS - 2, 50), 8)!.notes).toEqual([n(MAX_STEPS - 2, 50, 2)]);
  });

});

describe('a tap', () => {
  const note = n(2, 50);
  const drag = held([note], note);

  it('is a press that has hardly moved', () => {
    expect([isTap(2, 2), isTap(3, 3), isTap(-4, 0)]).toEqual([true, false, false]);
  });

  it('takes the note away, and a drag does not', () => {
    expect(tappedAway(drag)).toBe(note);
    expect(tappedAway({ ...drag, moved: true })).toBeNull();
  });

});

describe('choosing', () => {
  const a = n(0, 40, 4);
  const b = n(6, 45);
  const c = n(9, 60);

  it('takes what reaches into the box, whichever way it was dragged, on top of what was chosen', () => {
    expect(boxed([a, b, c], new Set([c]), sq(6, 45), sq(3, 40))).toEqual(new Set([c, a, b]));
    expect(boxed([a, b, c], new Set(), sq(4, 40), sq(5, 45))).toEqual(new Set());
  });

});
