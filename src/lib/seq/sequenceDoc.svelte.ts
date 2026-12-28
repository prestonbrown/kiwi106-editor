// The sequence on screen, what of it the synth has, and the step settings kept with it.

import { sameBytes } from '../midi/slotNames';
import { decodeSequence, encodeSequence, encodeStep, SEQUENCE_SIZE, type SeqStep, STEP_SIZE } from '../protocol/sequence';
import { changedSteps, type Note, notesFromSteps, stepsFromNotes } from './notes';
import type { SlotDoc, Transfer, Version } from './slotDoc';
import { fingerprint, keep, recall, type StepSettings } from './stepSettings';

const NEW_LENGTH = 16;
/** With more steps than this to change, the whole sequence is quicker on the cable. */
const STEPS_AT_ONCE = 30;
const KEEP_MS = 400;

export interface SequenceState {
  notes: Note[];
  length: number;
  name: string;
  settings: StepSettings;
}

export class SequenceDoc implements SlotDoc {
  readonly kind = 'sequence';
  notes = $state.raw<Note[]>([]);
  length = $state(NEW_LENGTH);
  name = $state('');
  settings = $state.raw<StepSettings>({});
  slot = $state<number | null>(null);
  dirty = $state(false);
  /** What the synth's memory holds, as far as it has been sent; null when something else may be in it. */
  held: SeqStep[] | null = null;
  private heldName = '';
  private raw: Uint8Array = new Uint8Array(SEQUENCE_SIZE);
  private keeping: ReturnType<typeof setTimeout> | undefined;
  /** What the settings of the unstored state are kept under. */
  private unstoredKey: string | null = null;
  /** The same for the sequence as opened or stored, which stays. */
  private storedKey: string | null = null;

  adopt(data: Uint8Array, slot: number | null): void {
    this.keepNow();
    const { name, steps, raw } = decodeSequence(data);
    this.raw = raw;
    this.held = steps;
    this.heldName = this.name = name;
    this.notes = notesFromSteps(steps);
    // A slot never written to holds one silent step.
    this.length = this.notes.length || steps.length > 1 ? steps.length : NEW_LENGTH;
    this.storedKey = fingerprint(stepsFromNotes(this.notes, this.length));
    this.unstoredKey = null;
    this.settings = recall(this.storedKey);
    this.slot = slot;
    this.dirty = false;
  }

  /** An edit on screen. Step settings alone are not something to store. */
  show({ notes, length, name, settings }: SequenceState): void {
    const moved = notes !== this.notes || length !== this.length || name !== this.name;
    [this.notes, this.length, this.name, this.settings] = [notes, length, name, settings];
    clearTimeout(this.keeping);
    this.keeping = setTimeout(() => this.keepSettings(), KEEP_MS);
    if (moved) this.dirty = true;
  }

  forget(): void {
    this.held = null;
  }

  /** True when `data` is what was last known to be there, `before`, which then counts as held again. */
  stillHolds(data: Uint8Array, before: SeqStep[] | null): boolean {
    if (!before || !sameBytes(data, this.encode(before, this.name))) return false;
    this.held = before;
    return true;
  }

  private encode(steps: SeqStep[], name: string): Uint8Array {
    return encodeSequence({ name, steps, raw: this.raw });
  }

  /** Single steps where that is enough, else the whole sequence. */
  next(): Transfer | null {
    if (!this.dirty) return null;
    const { held, name } = this;
    const steps = stepsFromNotes(this.notes, this.length);
    const changed = held ? changedSteps(held, steps) : [];
    if (!held || steps.length !== held.length || name !== this.heldName || changed.length > STEPS_AT_ONCE) {
      this.held = steps;
      this.heldName = name;
      return {
        run: (c) => c.sendSequenceEditBuffer(this.encode(steps, name)),
        missed: () => {
          if (this.held === steps) this.held = held;
        },
      };
    }
    if (!changed.length) return null;
    const step = changed[0];
    const bytes = new Uint8Array(STEP_SIZE);
    encodeStep(steps[step], bytes, 0);
    const now = held.with(step, steps[step]);
    this.held = now;
    return {
      run: (c) => c.setSequenceStep(step, bytes),
      missed: () => {
        if (this.held === now) this.held = held;
      },
    };
  }

  version(): Version {
    const { name, notes, length } = this;
    const steps = stepsFromNotes(notes, length);
    return {
      data: this.encode(steps, name),
      name,
      stored: (slot) => {
        [this.slot, this.held, this.heldName] = [slot, steps, name];
        this.dirty = this.notes !== notes || this.length !== length || this.name !== name;
        this.storedKey = fingerprint(steps);
        this.keepSettings();
      },
    };
  }

  refused(): void {
    [this.dirty, this.held] = [true, null];
  }

  /** Under the notes as they are now, in place of the last unstored state. */
  private keepSettings(): void {
    clearTimeout(this.keeping);
    this.keeping = undefined;
    const key = fingerprint(stepsFromNotes(this.notes, this.length));
    keep(key, this.settings, this.unstoredKey === key ? null : this.unstoredKey);
    this.unstoredKey = key === this.storedKey ? null : key;
  }

  private keepNow(): void {
    if (this.keeping !== undefined) this.keepSettings();
  }
}
