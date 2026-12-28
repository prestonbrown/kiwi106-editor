// What a pointer on the note grid does: where it is, what a press takes hold of, and what a drag makes of the notes.

import { MAX_STEPS, NOTE_MAX, NOTE_MIN } from '../protocol/sequence';
import { DEFAULT_LEVEL, end, type Note, type Notes, place, without } from './notes';

/** Pointer travel under this is a tap. */
const TAP_PX = 4;
/** A press this close to a note's right end stretches it. */
const EDGE_PX = 9;

export interface Square {
  step: number;
  note: number;
}

/** The square at a point of the grid, or the nearest one for a point outside it. */
export function squareAt(x: number, y: number, grid: { stepPx: number; rowPx: number; steps: number }): Square {
  return {
    step: Math.max(0, Math.min(grid.steps - 1, Math.floor(x / grid.stepPx))),
    note: Math.max(NOTE_MIN, Math.min(NOTE_MAX, NOTE_MAX - Math.floor(y / grid.rowPx))),
  };
}

export const noteAt = (notes: Notes, p: Square): Note | undefined => notes.find((n) => n.note === p.note && n.step <= p.step && end(n) > p.step);

/** `x` is from the grid's left. A short note keeps two thirds of its step for moving it. */
export const onRightEnd = (n: Note, x: number, stepPx: number): boolean => end(n) * stepPx - x < Math.min(EDGE_PX, stepPx / 3);

export const isTap = (dx: number, dy: number): boolean => Math.hypot(dx, dy) < TAP_PX;

/** The choice with one note, or anything else, taken into it or out of it. */
export function toggled<T>(selection: ReadonlySet<T>, item: T): Set<T> {
  const out = new Set(selection);
  if (!out.delete(item)) out.add(item);
  return out;
}

/** `before`, and the notes that reach into the box between two squares. */
export function boxed(notes: Notes, before: ReadonlySet<Note>, from: Square, to: Square): Set<Note> {
  const [s0, s1] = [Math.min(from.step, to.step), Math.max(from.step, to.step)];
  const [n0, n1] = [Math.min(from.note, to.note), Math.max(from.note, to.note)];
  return new Set([...before, ...notes.filter((n) => n.step <= s1 && end(n) > s0 && n.note >= n0 && n.note <= n1)]);
}

export interface NoteDrag {
  kind: 'draw' | 'move' | 'length';
  from: Square;
  /** The notes as they were when the drag began. */
  base: Notes;
  /** The ones it changes. */
  which: Note[];
  /** The one under the pointer. */
  grabbed: Note;
  moved: boolean;
  /** Released without moving, the note goes. */
  tapped: boolean;
}

/** A press on a note: its chosen companions come along. */
export function grab(notes: Notes, selection: ReadonlySet<Note>, hit: Note, from: Square, onEnd: boolean, tapRemoves: boolean): NoteDrag {
  const which = selection.has(hit) ? [...selection] : [hit];
  return { kind: onEnd ? 'length' : 'move', from, base: notes, which, grabbed: hit, moved: false, tapped: tapRemoves };
}

/** A press on an empty square draws a note there. Null when the synth cannot hold another. */
export function draw(notes: Notes, at: Square, lastLength: number): { notes: Note[]; drag: NoteDrag } | null {
  const level = notes.findLast((n) => n.step <= at.step)?.level ?? DEFAULT_LEVEL;
  const length = Math.max(1, Math.min(lastLength, MAX_STEPS - at.step));
  // A shorter note fits where the last length does not.
  for (const l of [length, 1]) {
    const note: Note = { step: at.step, note: at.note, length: l, level, slide: false };
    const out = place(notes, [note]);
    if (out) return { notes: out, drag: { kind: 'draw', from: at, base: notes, which: [note], grabbed: note, moved: false, tapped: false } };
  }
  return null;
}

export interface Dragged {
  /** The changed notes. */
  edited: Note[];
  /** The whole list with them in it; null when the synth cannot hold it. */
  notes: Note[] | null;
  /** Semitones moved from where the drag began. */
  up: number;
  /** Length for the next note drawn, after a stretch. */
  length: number | null;
}

/** The notes with the pointer on `to`. Null while the drag has changed nothing yet. */
export function dragTo(drag: NoteDrag, to: Square): Dragged | null {
  const { base, which, grabbed, from } = drag;
  let edited: Note[];
  let up = 0;
  let length: number | null = null;
  if (drag.kind === 'move') {
    // The notes stop together at the edges, keeping their places among themselves.
    const by = Math.max(-Math.min(...which.map((n) => n.step)), Math.min(MAX_STEPS - Math.max(...which.map(end)), to.step - from.step));
    up = Math.max(NOTE_MIN - Math.min(...which.map((n) => n.note)), Math.min(NOTE_MAX - Math.max(...which.map((n) => n.note)), to.note - from.note));
    if (!drag.moved && !by && !up) return null;
    edited = which.map((n) => ({ ...n, step: n.step + by, note: n.note + up }));
  } else {
    const longer = drag.kind === 'draw' ? Math.max(1, to.step - grabbed.step + 1) - grabbed.length : to.step - from.step;
    if (drag.kind === 'length' && !drag.moved && !longer) return null;
    edited = which.map((n) => ({ ...n, length: Math.max(1, Math.min(MAX_STEPS - n.step, n.length + longer)) }));
    length = Math.max(1, grabbed.length + longer);
  }
  return { edited, notes: place(without(base, new Set(which)), edited), up, length };
}

/** The note a release takes away: one tapped and not moved. */
export const tappedAway = (drag: NoteDrag): Note | null => (!drag.moved && drag.tapped ? drag.grabbed : null);
