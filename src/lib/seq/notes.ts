// A sequence as notes with a start and a length, the way a grid shows it, and back to the synth's steps.
// Edits return a new list, or null when the synth could not hold the result. Notes are never changed in place.

import { emptyStep, isHold, isRest, MAX_STEPS, NOTE_MAX, NOTE_MIN, type SeqStep, VOICES } from '../protocol/sequence';

export interface Note {
  /** First step, from 0. */
  step: number;
  /** Steps it sounds for. Every step after the first is a tie. */
  length: number;
  /** MIDI note, NOTE_MIN to NOTE_MAX. */
  note: number;
  /** 1-127. */
  level: number;
  /** Its first step is a tie as well: the pitch changes with no new attack. */
  slide: boolean;
}

export type Notes = readonly Note[];

export const DEFAULT_LEVEL = 100;
export const end = (n: Note) => n.step + n.length;
const inOrder = (a: Note, b: Note) => a.step - b.step || a.note - b.note;

/** A tied step carries its note's own level; one that differs is not kept. */
export function notesFromSteps(steps: readonly SeqStep[]): Note[] {
  const out: Note[] = [];
  const open: (Note | null)[] = Array(VOICES).fill(null);
  steps.forEach((s, step) => {
    for (let v = 0; v < VOICES; v++) {
      const note = s.notes[v];
      const last = open[v];
      if (isRest(s, v)) open[v] = null;
      else if (isHold(s, v) || (s.ties[v] && last?.note === note)) {
        if (last) last.length++;
      }
      else out.push((open[v] = { step, length: 1, note, level: Math.max(1, s.levels[v]), slide: s.ties[v] }));
    }
  });
  return out.sort(inOrder);
}

/** The synth's steps for these notes. Notes past `length` are cut off. */
export function stepsFromNotes(notes: Notes, length: number): SeqStep[] {
  const steps = Array.from({ length }, emptyStep);
  /** Step at which each voice is free again. */
  const free: number[] = Array(VOICES).fill(0);
  for (const n of [...notes].sort(inOrder)) {
    if (n.step >= length) continue;
    // A slide has to follow on in the voice of the note it leaves.
    const left = n.slide ? free.findIndex((f) => f > 0 && f === n.step) : -1;
    const v = left >= 0 ? left : free.findIndex((f) => f <= n.step);
    if (v < 0) continue;
    const last = Math.min(length, end(n));
    for (let i = n.step; i < last; i++) {
      steps[i].notes[v] = n.note;
      steps[i].levels[v] = n.level;
      steps[i].ties[v] = i > n.step || n.slide;
    }
    free[v] = last;
  }
  return steps;
}

/** How many notes sound on each step. */
export function countPerStep(notes: Notes, length: number): number[] {
  const count: number[] = Array(length).fill(0);
  for (const n of notes) for (let i = n.step; i < Math.min(length, end(n)); i++) count[i]++;
  return count;
}

const holdable = (notes: Notes) =>
  notes.every((n) => n.step >= 0 && end(n) <= MAX_STEPS && n.note >= NOTE_MIN && n.note <= NOTE_MAX) &&
  countPerStep(notes, MAX_STEPS).every((c) => c <= VOICES);

/** The same notes, each ending where the next one on its key begins. Notes that fit are returned as they are. */
export function apart(notes: Notes): Note[] {
  const sorted = [...notes].sort(inOrder);
  return sorted.flatMap((n, i) => {
    const next = sorted.slice(i + 1).find((m) => m.note === n.note);
    if (!next || next.step >= end(n)) return [n];
    return next.step > n.step ? [{ ...n, length: next.step - n.step }] : [];
  });
}

/** Puts notes over the rest. One key sounds once at a time, so an older note on the same key gives way. */
export function place(notes: Notes, added: Notes): Note[] | null {
  let rest = [...notes];
  const own = apart(added);
  for (const a of own)
    rest = rest.flatMap((n) => {
      if (n.note !== a.note || end(n) <= a.step || n.step >= end(a)) return [n];
      return n.step < a.step ? [{ ...n, length: a.step - n.step }] : [];
    });
  const out = [...rest, ...own].sort(inOrder);
  return holdable(out) ? out : null;
}

export const without = (notes: Notes, gone: ReadonlySet<Note>): Note[] => notes.filter((n) => !gone.has(n));

export interface Edited {
  notes: Note[];
  /** The changed notes, for the selection to follow. */
  changed: Note[];
}

/** Applies `edit` to some of the notes. */
export function change(notes: Notes, which: ReadonlySet<Note>, edit: (n: Note) => Note): Edited | null {
  const changed = apart(notes.filter((n) => which.has(n)).map(edit));
  const out = place(without(notes, which), changed);
  return out && { notes: out, changed };
}

export const move = (notes: Notes, which: ReadonlySet<Note>, steps: number, semitones: number) =>
  change(notes, which, (n) => ({ ...n, step: n.step + steps, note: n.note + semitones }));

export const resize = (notes: Notes, which: ReadonlySet<Note>, by: number) =>
  change(notes, which, (n) => ({ ...n, length: Math.max(1, n.length + by) }));

export const setLevel = (notes: Notes, which: ReadonlySet<Note>, level: number) =>
  change(notes, which, (n) => ({ ...n, level: Math.max(1, Math.min(127, Math.round(level))) }));

/** Plays the first `length` steps a second time after themselves. */
export function double(notes: Notes, length: number): Note[] | null {
  if (length * 2 > MAX_STEPS) return null;
  const kept = cut(notes, length);
  return place(kept, kept.map((n) => ({ ...n, step: n.step + length })));
}

/** Slides lose their meaning when the note before comes after, so they become plain notes. */
export const reverse = (notes: Notes, length: number): Note[] =>
  cut(notes, length)
    .map((n) => ({ ...n, step: length - end(n), slide: false }))
    .sort(inOrder);

/** What is left when the sequence ends after `length` steps. */
export const cut = (notes: Notes, length: number): Note[] =>
  notes.filter((n) => n.step < length).map((n) => (end(n) > length ? { ...n, length: length - n.step } : n));

/** Steps whose notes, ties or levels differ. */
export function changedSteps(before: readonly SeqStep[], after: readonly SeqStep[]): number[] {
  const same = (a: SeqStep, b: SeqStep) => a.notes.every((n, v) => n === b.notes[v] && a.ties[v] === b.ties[v] && a.levels[v] === b.levels[v]);
  return after.flatMap((s, i) => (before[i] && same(before[i], s) ? [] : [i]));
}
