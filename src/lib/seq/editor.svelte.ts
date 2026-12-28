// The sequence and pattern being edited. Every change goes to the synth's memory at once, so it is heard while
// the sequence plays; nothing is stored in a slot until asked.

import { readSurely, verifiedWrite, whyNotStored } from '../midi/backup';
import type { KiwiClient } from '../midi/client';
import type { SlotKind } from '../midi/slotNames';
import { GLOBAL_PARAM_BY_ID } from '../protocol/global';
import { getParam } from '../protocol/patch';
import { MAX_STEPS, type Pattern } from '../protocol/sequence';
import { app, type LoadedSlots } from '../state.svelte';
import { change, cut, double, type Edited, end, move, type Note, type Notes, place, resize, reverse, setLevel, without } from './notes';
import { StepPlayer } from './stepPlayer.svelte';
import { StepRecorder } from './stepRecorder.svelte';
import { PatternDoc } from './patternDoc.svelte';
import { SequenceDoc } from './sequenceDoc.svelte';
import type { SlotDoc } from './slotDoc';
import { put, rearrange, type StepSettings } from './stepSettings';

/** What undo goes back to. */
interface Snapshot {
  notes: Note[];
  length: number;
  name: string;
  settings: StepSettings;
  pattern: Pattern;
}

const UNDO_MAX = 200;
const PREVIEW_MS = 180;

const TOO_LONG = `${MAX_STEPS} steps is the most a sequence can have.`;
const FULL = 'Six notes is the most one step can hold.';
const SEQ_CHANNEL = GLOBAL_PARAM_BY_ID.get('seqChannelOut')!;

export class SequenceEditor {
  private readonly sequenceDoc = new SequenceDoc();
  private readonly patternDoc = new PatternDoc();
  selection = $state.raw<ReadonlySet<Note>>(new Set());
  /** The synth's memory has been read. */
  ready = $state(false);
  /** A slot is being opened or stored. */
  busy = $state(false);
  message = $state('');
  /** Counts the sequences put on screen, as opposed to edits of one. */
  opened = $state(0);
  copied = $state.raw<Note[]>([]);

  private undone = $state.raw<Snapshot[]>([]);
  private done = $state.raw<Snapshot[]>([]);
  private gesture: number | null = null;
  private client: KiwiClient | null = null;
  /** Which synth that is. */
  private synth = '';
  /** Once the sequence has been read, later connections are followed with the page closed too. */
  private following: (() => void) | undefined;
  /** The connection edits are being sent on, and the end of it. */
  private sendingTo: KiwiClient | null = null;
  private sent: Promise<void> = Promise.resolve();
  /** A slot is being opened: what is on screen is about to go. */
  private opening = false;
  private reading = false;
  private readAgain = false;
  private readonly player = new StepPlayer(
    () => this.sequenceDoc.held,
    () => this.settings,
  );
  private readonly recorder = new StepRecorder(this);

  constructor() {
    app.onSynthNote((note, on, at, channel) => this.heard(note, on, at, channel));
    app.onSlotsLoaded((loaded) => this.memoryReplaced(loaded));
  }

  /** The sequence or the pattern, for what can be done with either: opening, storing, its slot. */
  doc(kind: SlotKind): SlotDoc {
    return kind === 'sequence' ? this.sequenceDoc : this.patternDoc;
  }

  get notes(): Note[] {
    return this.sequenceDoc.notes;
  }

  get length(): number {
    return this.sequenceDoc.length;
  }

  get name(): string {
    return this.sequenceDoc.name;
  }

  get settings(): StepSettings {
    return this.sequenceDoc.settings;
  }

  get pattern(): Pattern {
    return this.patternDoc.pattern;
  }

  get slot(): number | null {
    return this.sequenceDoc.slot;
  }

  get dirty(): boolean {
    return this.sequenceDoc.dirty;
  }

  get patternSlot(): number | null {
    return this.patternDoc.slot;
  }

  get patternDirty(): boolean {
    return this.patternDoc.dirty;
  }

  get playing(): boolean {
    return this.player.playing;
  }

  get playStep(): number | null {
    return this.player.playStep;
  }

  get recording(): boolean {
    return this.recorder.recording;
  }

  /** Where the next recorded notes go. */
  get cursor(): number {
    return this.recorder.cursor;
  }

  set cursor(step: number) {
    this.recorder.cursor = step;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  get bpm(): number {
    return app.bpm;
  }

  // ---- The synth's memory -------------------------------------------------------------------

  /** Reads the synth's memory for a new connection. Edits not stored yet are sent to it instead. */
  async connect(): Promise<void> {
    this.following ??= app.onConnected(() => this.connected());
    const client = app.client;
    if (client === this.client) return;
    this.client = client;
    if (client) this.synth = app.synthKey();
    this.sequenceDoc.forget();
    // The slot was another synth's, for all that is known.
    this.sequenceDoc.slot = this.patternDoc.slot = null;
    this.player.stopWatching();
    if (!client) return void (this.ready = this.dirty || this.patternDirty);
    this.player.watch();
    await this.readMemory();
  }

  /** The same synth is back, perhaps with the page closed. Another one's memory waits until the page is opened. */
  private connected(): void {
    if (app.synthKey() === this.synth) void this.connect();
    else if (app.client !== this.client) this.player.stopWatching();
  }

  /** Something else was loaded over what is on screen: with `loaded`, or not known with what. */
  private memoryReplaced(loaded: LoadedSlots | null): void {
    if (!this.client || app.client !== this.client) return;
    if (loaded) {
      if (loaded.sequence) this.adopt('sequence', loaded.sequence, null);
      if (loaded.pattern) this.adopt('pattern', loaded.pattern, null);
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
        const before = this.sequenceDoc.held;
        // An edit made during the read has to send everything.
        this.sequenceDoc.forget();
        this.patternDoc.forget();
        if (this.dirty || this.patternDirty) void this.flush();
        if (this.dirty && this.patternDirty) continue;
        const client = this.client;
        const pattern = this.pattern;
        const done = await app.slotTransfer(async (c) => ({ sequence: this.dirty ? null : await c.getSequenceEditBuffer(), pattern: this.patternDirty ? null : await c.getPatternEditBuffer() }));
        if (!done || this.client !== client) continue;
        const read = done.value;
        if (read.sequence && !this.dirty && !(this.ready && this.sequenceDoc.stillHolds(read.sequence, before))) this.adopt('sequence', read.sequence, null);
        if (read.pattern && !this.patternDirty && !(this.ready && this.patternDoc.stillHolds(read.pattern, pattern))) this.adopt('pattern', read.pattern, null);
        this.ready = true;
      } while (this.readAgain);
    } catch (e) {
      app.fail(e);
    } finally {
      this.reading = false;
    }
  }

  /** Puts another sequence or pattern on screen, from the synth's memory. */
  private adopt(kind: SlotKind, data: Uint8Array, slot: number | null): void {
    this.doc(kind).adopt(data, slot);
    if (kind === 'pattern') {
      // Undo goes on with the sequence and leaves this pattern alone.
      const { pattern } = this;
      this.done = this.done.map((d) => ({ ...d, pattern }));
      this.undone = this.undone.map((d) => ({ ...d, pattern }));
      return;
    }
    this.selection = new Set();
    this.done = this.undone = [];
    this.cursor = 0;
    this.opened++;
    this.player.lost();
  }

  /** Sends what the synth does not have yet. */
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
      const next = this.patternDoc.next() ?? this.sequenceDoc.next();
      if (!next) return;
      const ran = await app.slotTransfer((c) => next.run(c));
      if (ran || !next.missed) continue;
      next.missed();
      return;
    }
  }

  async open(kind: SlotKind, slot: number): Promise<void> {
    await this.whileBusy(async () => {
      this.opening = true;
      try {
        // A step still on its way belongs to the sequence that is going.
        await this.sent;
        const read = await app.slotTransfer((c) => readSurely(c, kind, slot));
        if (!read) return;
        const data = read.value;
        if (!data) throw new Error(`Slot ${slot + 1} did not arrive whole. Open it again.`);
        this.adopt(kind, data, slot);
        if (kind === 'sequence') this.player.restart();
        app.slotStored(kind, slot, this.doc(kind).name);
      } catch (e) {
        // The read may have loaded the slot all the same.
        this.sequenceDoc.forget();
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
      const doc = this.doc(kind);
      const version = doc.version();
      const result = await app.slotTransfer(async (c) => {
        const written = await verifiedWrite(c, kind, slot, version.data);
        return { written, why: written.ok ? '' : await whyNotStored(c, written) };
      });
      if (!result) return;
      const { written, why } = result.value;
      if (!written.ok) {
        // Reading the slot back loaded what it holds.
        doc.refused();
        void this.flush();
        throw new Error(why);
      }
      stored = true;
      app.slotStored(kind, slot, version.name);
      version.stored(slot);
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
    this.patternDoc.show(s.pattern);
    this.sequenceDoc.show(s);
    const notes = new Set(s.notes);
    this.selection = new Set([...this.selection].filter((n) => notes.has(n)));
    this.cursor = Math.min(this.cursor, s.length);
    void this.flush();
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

  // ---- Playing and recording ----------------------------------------------------------------

  play(on: boolean): void {
    if (!app.client || on === this.playing) return;
    this.recorder.recording = false;
    this.player.play(on);
  }

  stop(): void {
    this.play(false);
  }

  private heard(note: number, on: boolean, at: number, channel: number): void {
    if (this.playing) {
      if (on && channel === getParam(app.globals, SEQ_CHANNEL)) this.player.heard(note, at);
    } else if (this.recording) this.key(note, on);
  }

  /** A key of the synth or on screen. While recording, keys held together go on one step. */
  key(note: number, on: boolean): void {
    this.recorder.key(note, on);
  }

  record(on: boolean): void {
    this.recorder.record(on);
  }

  rest(): void {
    this.recorder.rest();
  }

  tie(): void {
    this.recorder.tie();
  }

  setNotes(notes: Note[], length: number): void {
    this.apply({ notes, length });
  }

  /** Sounds a note being drawn. Not while playing: a key would move the sequence. */
  preview(note: number): void {
    if (this.playing || !app.client) return;
    app.noteOn(note);
    setTimeout(() => app.noteOff(note), PREVIEW_MS);
  }
}

export const editor = new SequenceEditor();
