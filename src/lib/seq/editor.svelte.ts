// The sequence and pattern being edited. Every change goes to the synth's memory at once, so it is heard while
// the sequence plays; nothing is stored in a slot until asked.

import { readSurely, verifiedWrite, whyNotStored } from '../midi/backup';
import type { KiwiClient } from '../midi/client';
import { sameBytes, type SlotKind } from '../midi/slotNames';
import { GLOBAL_PARAM_BY_ID } from '../protocol/global';
import { getParam, PATCH_PARAM_BY_ID } from '../protocol/patch';
import {
  decodePattern, decodeSequence, encodePattern, encodeSequence, encodeStep, MAX_STEPS, NOTE_MAX, NOTE_MIN, PATTERN_SECTIONS, type Pattern,
  SEQUENCE_SIZE, type SeqStep, STEP_SIZE,
} from '../protocol/sequence';
import { noteName } from '../noteNames';
import { stepMs, tempoBpm } from '../protocol/timing';
import { app, type LoadedSlots } from '../state.svelte';
import { change, changedSteps, cut, DEFAULT_LEVEL, double, type Edited, end, move, type Note, type Notes, notesFromSteps, place, resize, reverse, setLevel, stepsFromNotes, without } from './notes';
import { Playhead } from './playhead';
import { fingerprint, keep, put, rearrange, recall, type StepSettings, usedSettings, valuesFor } from './stepSettings';

/** What undo goes back to. */
interface Snapshot {
  notes: Note[];
  length: number;
  name: string;
  settings: StepSettings;
  pattern: Pattern;
}

const NEW_LENGTH = 16;
const UNDO_MAX = 200;
/** With more steps than this to change, the whole sequence is quicker on the cable. */
const STEPS_AT_ONCE = 30;
const TICK_MS = 8;
/** A step's settings go out this long before it, or this share of a short step. */
const LEAD_MS = 60;
const LEAD_SHARE = 0.35;
/** Time one setting takes on the cable. */
const MESSAGE_MS = 4;
const KEEP_MS = 400;
const PREVIEW_MS = 180;

const TOO_LONG = `${MAX_STEPS} steps is the most a sequence can have.`;
const FULL = 'Six notes is the most one step can hold.';
const SEQ_CHANNEL = GLOBAL_PARAM_BY_ID.get('seqChannelOut')!;
const patchValue = (id: string) => getParam(app.editBuffer, PATCH_PARAM_BY_ID.get(id)!);
const emptyPattern = (): Pattern => ({ name: '', sections: Array(PATTERN_SECTIONS).fill(true), length: PATTERN_SECTIONS });

export class SequenceEditor {
  notes = $state.raw<Note[]>([]);
  length = $state(NEW_LENGTH);
  name = $state('');
  settings = $state.raw<StepSettings>({});
  selection = $state.raw<ReadonlySet<Note>>(new Set());
  /** Slot it was opened from or stored in, from 0. Null when read from the synth's memory: that does not say. */
  slot = $state<number | null>(null);
  dirty = $state(false);
  pattern = $state.raw<Pattern>(emptyPattern());
  patternSlot = $state<number | null>(null);
  patternDirty = $state(false);
  /** The synth's memory has been read. */
  ready = $state(false);
  /** A slot is being opened or stored. */
  busy = $state(false);
  message = $state('');
  /** Counts the sequences put on screen, as opposed to edits of one. */
  opened = $state(0);
  /** The step the synth is playing. */
  playStep = $state<number | null>(null);
  recording = $state(false);
  /** Where the next recorded notes go. */
  cursor = $state(0);
  copied = $state.raw<Note[]>([]);

  private undone = $state.raw<Snapshot[]>([]);
  private done = $state.raw<Snapshot[]>([]);
  private gesture: number | null = null;
  private raw: Uint8Array = new Uint8Array(SEQUENCE_SIZE);
  /** What the synth's memory holds, as far as it has been sent; null when something else may be in it. */
  private held: SeqStep[] | null = null;
  private heldName = '';
  private patternUnsent = false;
  private client: KiwiClient | null = null;
  /** The connection edits are being sent on, and the end of it. */
  private sendingTo: KiwiClient | null = null;
  private sent: Promise<void> = Promise.resolve();
  /** A slot is being opened: what is on screen is about to go. */
  private opening = false;
  private reading = false;
  private readAgain = false;
  private readonly head = new Playhead(() => this.held ?? [], (step) => this.stepMs(step));
  private timer: ReturnType<typeof setInterval> | undefined;
  private preparedAt = -Infinity;
  /** Step settings have gone to the synth since they were last put back. */
  private used = false;
  private keeping: ReturnType<typeof setTimeout> | undefined;
  /** What the settings of the unstored state are kept under. */
  private unstoredKey: string | null = null;
  /** The same for the sequence as opened or stored, which stays. */
  private storedKey: string | null = null;
  private keysDown = new Set<number>();
  private chord: number[] = [];

  constructor() {
    app.onSynthNote((note, on, at, channel) => this.heard(note, on, at, channel));
    app.onSlotsLoaded((loaded) => this.memoryReplaced(loaded));
  }

  get playing(): boolean {
    void app.rev;
    return patchValue('seqEnable') === 1;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  get bpm(): number {
    void app.rev;
    if (app.clockFrom && app.clockBpm) return app.clockBpm;
    return tempoBpm(app.editBuffer, app.globals);
  }

  stepMs(step: number): number {
    return stepMs(patchValue('seqClockDivide'), this.bpm, step);
  }

  // ---- The synth's memory -------------------------------------------------------------------

  /** Reads the synth's memory for a new connection. Edits not stored yet are sent to it instead. */
  async connect(): Promise<void> {
    const client = app.client;
    if (client === this.client) return;
    this.client = client;
    this.held = null;
    // The slot was another synth's, for all that is known.
    this.slot = this.patternSlot = null;
    this.stopWatching();
    if (!client) return void (this.ready = this.dirty || this.patternDirty);
    this.watch();
    await this.readMemory();
  }

  /** Something else was loaded over what is on screen: with `loaded`, or not known with what. */
  private memoryReplaced(loaded: LoadedSlots | null): void {
    if (!this.client || app.client !== this.client) return;
    if (loaded) {
      if (loaded.sequence) this.adopt(loaded.sequence, null);
      if (loaded.pattern) this.adoptPattern(loaded.pattern, null);
      return;
    }
    if (!this.opening) void this.readMemory();
  }

  /** Unstored edits go to the synth; what has none is read from it. */
  private async readMemory(): Promise<void> {
    if (this.reading) return void (this.readAgain = true);
    this.reading = true;
    try {
      do {
        this.readAgain = false;
        const before = this.held;
        // An edit made during the read has to send everything.
        this.held = null;
        if (this.patternDirty) this.patternUnsent = true;
        if (this.dirty || this.patternDirty) void this.flush();
        if (this.dirty && this.patternDirty) continue;
        const client = this.client;
        const pattern = this.pattern;
        const read = await app.slotTransfer(async (c) => ({ sequence: this.dirty ? null : await c.getSequenceEditBuffer(), pattern: this.patternDirty ? null : await c.getPatternEditBuffer() }));
        if (!read || this.client !== client) continue;
        if (read.sequence && !this.dirty) {
          const same = before && this.ready && sameBytes(read.sequence, encodeSequence({ name: this.name, steps: before, raw: this.raw }));
          if (same) this.held = before;
          else this.adopt(read.sequence, null);
        }
        if (read.pattern && !this.patternDirty && !(this.ready && sameBytes(read.pattern, encodePattern(pattern)))) this.adoptPattern(read.pattern, null);
        this.ready = true;
      } while (this.readAgain);
    } catch (e) {
      app.fail(e);
    } finally {
      this.reading = false;
    }
  }

  private adopt(data: Uint8Array, slot: number | null): void {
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
    this.selection = new Set();
    this.done = this.undone = [];
    this.cursor = 0;
    this.opened++;
    this.head.reset();
  }

  private adoptPattern(data: Uint8Array, slot: number | null): void {
    // A slot never written to is all zeros.
    this.pattern = data.some((b) => b) ? decodePattern(data) : emptyPattern();
    this.patternSlot = slot;
    this.patternDirty = this.patternUnsent = false;
    // Undo goes on with the sequence and leaves this pattern alone.
    const { pattern } = this;
    this.done = this.done.map((d) => ({ ...d, pattern }));
    this.undone = this.undone.map((d) => ({ ...d, pattern }));
  }

  /** Sends what the synth does not have yet: single steps where that is enough, else the whole sequence. */
  private flush(): Promise<void> {
    const client = this.client;
    if (!client || app.client !== client || this.opening || this.sendingTo === client) return this.sent;
    this.sendingTo = client;
    this.sent = this.sendAll(client)
      .catch((e) => {
        if (app.client === client) app.fail(e);
      })
      .finally(() => {
        if (this.sendingTo === client) this.sendingTo = null;
      });
    return this.sent;
  }

  private async sendAll(client: KiwiClient): Promise<void> {
    while (app.client === client && !this.opening) {
      if (this.patternUnsent) {
        this.patternUnsent = false;
        await app.slotTransfer((c) => c.sendPatternEditBuffer(encodePattern(this.pattern)));
        continue;
      }
      if (!this.dirty) return;
      const { held, name } = this;
      const steps = stepsFromNotes(this.notes, this.length);
      const changed = held ? changedSteps(held, steps) : [];
      if (!held || steps.length !== held.length || name !== this.heldName || changed.length > STEPS_AT_ONCE) {
        this.held = steps;
        this.heldName = name;
        const sent = await app.slotTransfer(async (c) => (await c.sendSequenceEditBuffer(encodeSequence({ name, steps, raw: this.raw })), true));
        if (sent) continue;
        if (this.held === steps) this.held = held;
        return;
      }
      if (!changed.length) return;
      const step = changed[0];
      const bytes = new Uint8Array(STEP_SIZE);
      encodeStep(steps[step], bytes, 0);
      const now = held.with(step, steps[step]);
      this.held = now;
      const sent = await app.slotTransfer(async (c) => (await c.setSequenceStep(step, bytes), true));
      if (sent) continue;
      if (this.held === now) this.held = held;
      return;
    }
  }

  async open(kind: SlotKind, slot: number): Promise<void> {
    await this.whileBusy(async () => {
      this.opening = true;
      try {
        // A step still on its way belongs to the sequence that is going.
        await this.sent;
        const data = await app.slotTransfer((c) => readSurely(c, kind, slot));
        if (data === undefined) return;
        if (!data) throw new Error(`Slot ${slot + 1} did not arrive whole. Open it again.`);
        if (kind === 'sequence') {
          this.adopt(data, slot);
          if (this.playing) this.head.start();
        } else this.adoptPattern(data, slot);
        app.slotStored(kind, slot, kind === 'sequence' ? this.name : this.pattern.name);
      } catch (e) {
        // The read may have loaded the slot all the same.
        this.held = null;
        throw e;
      } finally {
        this.opening = false;
        void this.flush();
      }
    });
  }

  /** Stores in a slot and reads it back. False, with the reason on screen, if the slot does not hold it. */
  async store(kind: SlotKind, slot: number): Promise<boolean> {
    let stored = false;
    await this.whileBusy(async () => {
      const { name, notes, length, pattern } = this;
      const steps = stepsFromNotes(notes, length);
      const data = kind === 'sequence' ? encodeSequence({ name, steps, raw: this.raw }) : encodePattern(pattern);
      const result = await app.slotTransfer(async (c) => {
        const written = await verifiedWrite(c, kind, slot, data);
        return { written, why: written.ok ? '' : await whyNotStored(c, written) };
      });
      if (!result) return;
      const { written, why } = result;
      if (!written.ok) {
        // Reading the slot back loaded what it holds.
        if (kind === 'sequence') [this.dirty, this.held] = [true, null];
        else this.patternDirty = this.patternUnsent = true;
        void this.flush();
        throw new Error(why);
      }
      stored = true;
      app.slotStored(kind, slot, kind === 'sequence' ? name : pattern.name);
      if (kind === 'sequence') {
        [this.slot, this.held, this.heldName] = [slot, steps, name];
        this.dirty = this.notes !== notes || this.length !== length || this.name !== name;
        this.storedKey = fingerprint(steps);
        this.keepSettings();
      } else [this.patternSlot, this.patternDirty] = [slot, this.pattern !== pattern];
      void this.flush();
    });
    return stored;
  }

  private async whileBusy(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.message = '';
    try {
      await work();
    } catch (e) {
      app.fail(e);
    } finally {
      this.busy = false;
    }
  }

  // ---- Edits --------------------------------------------------------------------------------

  private snapshot(): Snapshot {
    const { notes, length, name, settings, pattern } = this;
    return { notes, length, name, settings, pattern };
  }

  /** Every edit goes through here. Changes with the same `gesture` are one undo step. */
  private apply(next: Partial<Snapshot>, gesture: number | null = null): void {
    if (this.opening) return;
    const before = this.snapshot();
    if (gesture === null || gesture !== this.gesture) this.done = [...this.done.slice(1 - UNDO_MAX), before];
    this.undone = [];
    this.message = '';
    this.show({ ...before, ...next });
    this.gesture = gesture;
  }

  private show(s: Snapshot): void {
    const moved = s.notes !== this.notes || s.length !== this.length || s.name !== this.name;
    if (s.pattern !== this.pattern) [this.pattern, this.patternDirty, this.patternUnsent] = [s.pattern, true, true];
    ({ notes: this.notes, length: this.length, name: this.name, settings: this.settings } = s);
    const notes = new Set(s.notes);
    this.selection = new Set([...this.selection].filter((n) => notes.has(n)));
    this.cursor = Math.min(this.cursor, s.length);
    clearTimeout(this.keeping);
    this.keeping = setTimeout(() => this.keepSettings(), KEEP_MS);
    if (moved) this.dirty = true;
    void this.flush();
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

  undo(): void {
    const s = this.done.at(-1);
    if (!s || this.opening) return;
    this.undone = [...this.undone, this.snapshot()];
    this.done = this.done.slice(0, -1);
    this.gesture = null;
    this.show(s);
  }

  redo(): void {
    const s = this.undone.at(-1);
    if (!s || this.opening) return;
    this.done = [...this.done, this.snapshot()];
    this.undone = this.undone.slice(0, -1);
    this.gesture = null;
    this.show(s);
  }

  /** Takes an edited list, or says why the synth cannot hold it. */
  edit(notes: Note[] | null, selected: Iterable<Note> = [], gesture: number | null = null): boolean {
    if (!notes) {
      this.message = FULL;
      return false;
    }
    // A note past the end makes the sequence longer, and a drag that comes back gives the steps back.
    const before = gesture !== null && gesture === this.gesture ? this.done.at(-1)!.length : this.length;
    const last = Math.max(before, ...notes.map(end));
    this.apply({ notes, length: last }, gesture);
    this.selection = new Set(selected);
    return true;
  }

  remove(which: ReadonlySet<Note> = this.selection): void {
    if (which.size) this.edit(without(this.notes, which));
  }

  /** Moves the chosen notes. */
  shift(steps: number, semitones: number): void {
    this.change(move(this.notes, this.selection, steps, semitones));
  }

  lengthen(by: number): void {
    this.change(resize(this.notes, this.selection, by));
  }

  setLevel(which: ReadonlySet<Note>, level: number, gesture: number | null = null): void {
    const chosen = this.selection;
    const edited = setLevel(this.notes, which, level);
    if (!edited) return;
    this.apply({ notes: edited.notes }, gesture);
    if (which === chosen) this.selection = new Set(edited.changed);
  }

  private change(edited: Edited | null): void {
    // At an edge of the grid nothing moves, which needs no words.
    if (edited) this.edit(edited.notes, edited.changed);
  }

  /** Chosen notes follow on from the note before with no new attack, or attack again. */
  slide(): void {
    const all = [...this.selection].every((n) => n.slide);
    this.change(change(this.notes, this.selection, (n) => ({ ...n, slide: !all })));
  }

  copy(): void {
    if (!this.selection.size) return;
    const first = Math.min(...[...this.selection].map((n) => n.step));
    this.copied = [...this.selection].map((n) => ({ ...n, step: n.step - first }));
  }

  /** After the chosen notes, or at the step being played or recorded. */
  paste(): void {
    if (!this.copied.length) return;
    const from = this.selection.size ? Math.max(...[...this.selection].map(end)) : this.cursor;
    const span = Math.max(...this.copied.map(end));
    if (from + span > MAX_STEPS) return void (this.message = TOO_LONG);
    const added = this.copied.map((n) => ({ ...n, step: n.step + from }));
    this.edit(place(this.notes, added), added);
  }

  setLength(length: number, gesture: number | null = null): void {
    const l = Math.max(1, Math.min(MAX_STEPS, length));
    if (l !== this.length) this.apply({ length: l, notes: cut(this.notes, l) }, gesture);
  }

  rename(name: string): void {
    if (name !== this.name) this.apply({ name });
  }

  clear(): void {
    this.apply({ notes: [], settings: {} });
  }

  double(): void {
    const { length } = this;
    const notes = double(this.notes, length);
    if (!notes) return void (this.message = TOO_LONG);
    this.apply({ notes, length: length * 2, settings: rearrange(this.settings, (i) => (i < length * 2 ? i % length : null)) });
  }

  reverse(): void {
    const { length } = this;
    this.apply({ notes: reverse(this.notes, length), settings: rearrange(this.settings, (i) => (i < length ? length - 1 - i : null)) });
  }

  /** Replaces the whole sequence, as when a file is opened. */
  replace(notes: Notes, length: number, name: string): void {
    this.apply({ notes: [...notes], length, name, settings: {} });
    this.selection = new Set();
    this.opened++;
  }

  setStep(id: string, steps: Iterable<number>, value: number | null, gesture: number | null = null): void {
    const unused = value === null && !this.settings[id];
    if (unused) return;
    this.apply({ settings: put(this.settings, id, steps, value) }, gesture);
  }

  // ---- Pattern ------------------------------------------------------------------------------

  editPattern(change: Partial<Pattern>, gesture: number | null = null): void {
    this.apply({ pattern: { ...this.pattern, ...change } }, gesture);
  }

  // ---- Playing ------------------------------------------------------------------------------

  play(on: boolean): void {
    if (!app.client || on === this.playing) return;
    this.recording = false;
    if (on) {
      this.head.start();
      this.prepare(0);
    } else {
      this.head.reset();
      this.playStep = null;
    }
    app.setPatchParam(PATCH_PARAM_BY_ID.get('seqEnable')!, on ? 1 : 0);
    if (!on) app.setStepValues(new Map());
  }

  private watch(): void {
    this.timer ??= setInterval(() => this.tick(performance.now()), TICK_MS);
  }

  private stopWatching(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.playStep = null;
    this.head.reset();
  }

  private tick(now: number): void {
    const at = this.playing ? this.head.at(now) : null;
    if (this.playStep !== (at?.step ?? null)) this.playStep = at?.step ?? null;
    if (!this.playing) return void (this.used && this.dropSettings());
    // Nothing goes to the synth in the middle of a job, which has put the sound's own values back.
    if (!at || app.jobRunning || app.namesProgress !== null) return;
    const count = usedSettings(this.settings).length;
    if (!count) return void (this.used && this.dropSettings());
    const ms = this.stepMs(at.step);
    const next = at.at + ms;
    if (now < next - Math.min(LEAD_MS, ms * LEAD_SHARE) - count * MESSAGE_MS || Math.abs(this.preparedAt - next) < ms / 2) return;
    this.preparedAt = next;
    this.prepare((at.step + 1) % (this.held?.length ?? 1));
  }

  /** Gives the synth what a step needs. */
  private prepare(step: number): void {
    this.used = usedSettings(this.settings).length > 0;
    const values = valuesFor(this.settings, step, patchValue);
    app.setStepValues(new Map([...values].filter(([id, value]) => value !== patchValue(id))));
  }

  private dropSettings(): void {
    this.used = false;
    app.setStepValues(new Map());
  }

  // ---- Keys ---------------------------------------------------------------------------------

  private heard(note: number, on: boolean, at: number, channel: number): void {
    if (this.playing) {
      if (on && channel === getParam(app.globals, SEQ_CHANNEL)) this.head.heard(note, at);
    } else if (this.recording) this.key(note, on);
  }

  /** A key of the synth or on screen. While recording, keys held together go on one step. */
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
    if (notes.some((n) => n.note < NOTE_MIN || n.note > NOTE_MAX)) return void (this.message = `The sequencer plays ${noteName(NOTE_MIN)} to ${noteName(NOTE_MAX)}.`);
    // A step recorded again starts over.
    if (this.edit(place(this.emptied(step), notes), notes)) this.cursor = Math.min(MAX_STEPS, step + 1);
    if (this.cursor >= MAX_STEPS) this.recording = false;
  }

  record(on: boolean): void {
    if (on) {
      this.play(false);
      const chosen = [...this.selection].map((n) => n.step);
      this.cursor = chosen.length ? Math.min(...chosen) : this.cursor >= this.length ? 0 : this.cursor;
    }
    this.keysDown.clear();
    this.chord = [];
    this.recording = on;
  }

  /** The notes without what sounds on one step. */
  private emptied(step: number): Note[] {
    return this.notes.flatMap((n) => (n.step === step ? [] : n.step < step && end(n) > step ? [{ ...n, length: step - n.step }] : [n]));
  }

  /** Leaves the step empty and goes on. */
  rest(): void {
    const step = this.cursor;
    if (step >= MAX_STEPS) return;
    this.apply({ notes: this.emptied(step), length: Math.max(this.length, step + 1) });
    this.cursor = step + 1;
    if (this.cursor >= MAX_STEPS) this.recording = false;
  }

  /** Holds the notes just recorded for one more step. */
  tie(): void {
    const last = this.notes.filter((n) => end(n) === this.cursor);
    if (!last.length || this.cursor >= MAX_STEPS) return;
    const longer = last.map((n) => ({ ...n, length: n.length + 1 }));
    if (this.edit(place(without(this.notes, new Set(last)), longer), longer)) this.cursor++;
  }

  /** Sounds a note being drawn. Not while playing: a key would move the sequence. */
  preview(note: number): void {
    if (this.playing || !app.client) return;
    app.noteOn(note);
    setTimeout(() => app.noteOff(note), PREVIEW_MS);
  }
}

export const editor = new SequenceEditor();
