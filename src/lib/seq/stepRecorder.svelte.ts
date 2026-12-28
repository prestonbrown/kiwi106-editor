// Recording step by step from the keys: keys held together go on one step, then the cursor moves on.

import { noteName } from '../noteNames';
import { MAX_STEPS, NOTE_MAX, NOTE_MIN } from '../protocol/sequence';
import { DEFAULT_LEVEL, end, type Note, place, without } from './notes';

/** The sequence recorded into. */
export interface Recorded {
  readonly notes: Note[];
  readonly length: number;
  readonly selection: ReadonlySet<Note>;
  message: string;
  /** Takes an edited list. False when the synth cannot hold it. */
  edit(notes: Note[] | null, selected?: Iterable<Note>): boolean;
  setNotes(notes: Note[], length: number): void;
  /** Stops the synth's sequencer. */
  stop(): void;
}

export class StepRecorder {
  recording = $state(false);
  /** Where the next recorded notes go. */
  cursor = $state(0);

  private keysDown = new Set<number>();
  private chord: number[] = [];

  constructor(private readonly sequence: Recorded) {}

  key(note: number, on: boolean): void {
    if (!this.recording) return;
    if (on) {
      this.keysDown.add(note);
      this.chord.push(note);
      return;
    }
    this.keysDown.delete(note);
    if (this.keysDown.size || !this.chord.length) return;
    const step = this.cursor;
    const notes = [...new Set(this.chord)].map((n): Note => ({ step, note: n, length: 1, level: DEFAULT_LEVEL, slide: false }));
    this.chord = [];
    if (notes.some((n) => n.note < NOTE_MIN || n.note > NOTE_MAX)) return void (this.sequence.message = `The sequencer plays ${noteName(NOTE_MIN)} to ${noteName(NOTE_MAX)}.`);
    // A step recorded again starts over.
    if (this.sequence.edit(place(this.emptied(step), notes), notes)) this.cursor = Math.min(MAX_STEPS, step + 1);
    if (this.cursor >= MAX_STEPS) this.recording = false;
  }

  record(on: boolean): void {
    if (on) {
      this.sequence.stop();
      const chosen = [...this.sequence.selection].map((n) => n.step);
      this.cursor = chosen.length ? Math.min(...chosen) : this.cursor >= this.sequence.length ? 0 : this.cursor;
    }
    this.keysDown.clear();
    this.chord = [];
    this.recording = on;
  }

  /** The notes without what sounds on one step. */
  private emptied(step: number): Note[] {
    return this.sequence.notes.flatMap((n) => (n.step === step ? [] : n.step < step && end(n) > step ? [{ ...n, length: step - n.step }] : [n]));
  }

  /** Leaves the step empty and goes on. */
  rest(): void {
    const step = this.cursor;
    if (step >= MAX_STEPS) return;
    this.sequence.setNotes(this.emptied(step), Math.max(this.sequence.length, step + 1));
    this.cursor = step + 1;
    if (this.cursor >= MAX_STEPS) this.recording = false;
  }

  /** Holds the notes just recorded for one more step. */
  tie(): void {
    const { notes } = this.sequence;
    const last = notes.filter((n) => end(n) === this.cursor);
    if (!last.length || this.cursor >= MAX_STEPS) return;
    const longer = last.map((n) => ({ ...n, length: n.length + 1 }));
    if (this.sequence.edit(place(without(notes, new Set(last)), longer), longer)) this.cursor++;
  }
}
