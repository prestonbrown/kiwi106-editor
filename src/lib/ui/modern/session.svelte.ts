// Undo, the A/B pair and the marks for changed settings, over the shared edit buffer.
// Everything reaches the synth one setting at a time, the same way as a fader move.

import { sameBytes } from '../../midi/slotNames';
import { getParam, PATCH_PARAMS } from '../../protocol/patch';
import { app, type LeftSound } from '../../state.svelte';
import { def, max, set, val } from '../patchValues.svelte';
import { initial } from './initial';
import { type Change, History, type Values } from './history';

export type Side = 'a' | 'b';
const other = (s: Side): Side => (s === 'a' ? 'b' : 'a');

/** A sound left with unsaved edits, and everything needed to go on editing it. */
interface Kept {
  bytes: Uint8Array;
  index: number | null;
  dirty: boolean;
  loaded: Uint8Array;
  original: Uint8Array;
  loadedDirty: boolean;
  parked: Uint8Array | null;
  side: Side;
  histories: Record<Side, History>;
}

const KEPT_SOUNDS = 20;

class Session {
  /** The side being heard and edited. */
  side = $state<Side>('a');
  /** Makes every drag, wheel notch and arrow key a fine one, as Shift does. */
  fine = $state(false);
  /** The fader or number last used, for the Reset key. */
  current = $state<string | null>(null);
  /** The buffer this session belongs to; loading a patch replaces it. */
  private buffer: Uint8Array | null = null;
  /** That buffer as of the last step recorded, to tell what another view has changed. */
  private seen: Uint8Array = app.editBuffer;
  /** The sound as loaded or last stored. */
  private loaded: Uint8Array = app.editBuffer;
  /** The sound as loaded. */
  private original: Uint8Array = app.editBuffer;
  /** Whether that sound already differed from the stored patch. */
  private loadedDirty = false;
  private parked: Uint8Array | null = null;
  private histories: Record<Side, History> = { a: new History(), b: new History() };
  /** Sounds that undo can return to, and those it has returned from. */
  private back: Kept[] = [];
  private forward: Kept[] = [];

  constructor() {
    this.begin();
    app.onSound((left) => this.replaced(left));
    app.onStored((sound) => this.stored(sound));
  }

  /** Forgets every step and kept sound. */
  clear(): void {
    this.back = [];
    this.forward = [];
    this.buffer = null;
  }

  /** Takes in what has happened to the sound since the last look. */
  follow(): void {
    if (app.editBuffer !== this.buffer) this.begin();
    else this.sync(app.editBuffer);
  }

  private begin(): void {
    this.buffer = app.editBuffer;
    this.seen = app.editBuffer.slice();
    this.loaded = app.editBuffer.slice();
    this.original = this.loaded;
    this.loadedDirty = app.dirty;
    this.parked = null;
    this.histories = { a: new History(), b: new History() };
    this.side = 'a';
  }

  /** Settings changed elsewhere become a step of their own. */
  private sync(buffer: Uint8Array): void {
    const changes: Change[] = [];
    for (const p of PATCH_PARAMS) {
      const before = getParam(this.seen, p);
      const after = getParam(buffer, p);
      if (before !== after) changes.push({ id: p.id, before, after });
    }
    this.seen = buffer.slice();
    if (!changes.length) return;
    this.forward = [];
    this.histories[this.side].record(changes, null, performance.now());
  }

  private keep(buffer: Uint8Array, index: number | null, dirty: boolean): Kept {
    const { loaded, original, loadedDirty, parked, side, histories } = this;
    return { bytes: buffer.slice(), index, dirty, loaded, original, loadedDirty, parked, side, histories };
  }

  /** Another sound has been loaded. One with unsaved edits stays within reach of undo. */
  private replaced(left: LeftSound): void {
    if (left.buffer === this.buffer) this.sync(left.buffer);
    if (left.dirty && left.buffer === this.buffer) this.back = [...this.back, this.keep(left.buffer, left.index, true)].slice(-KEPT_SOUNDS);
    this.forward = [];
    this.begin();
  }

  /** Swaps the sound for the last one in `from`, and puts this one in `to`. */
  private travel(from: Kept[], to: Kept[]): void {
    if (app.loading) return;
    const next = from.pop();
    if (!next) return;
    to.push(this.keep(app.editBuffer, app.currentIndex, app.dirty));
    ({ loaded: this.loaded, original: this.original, loadedDirty: this.loadedDirty, parked: this.parked, side: this.side, histories: this.histories } = next);
    this.buffer = next.bytes.slice();
    this.seen = next.bytes.slice();
    // The patch may have been moved to another slot since, and WRITE must not take what is there now for it.
    const there = next.index === null ? null : app.library.patches[next.index];
    const moved = there && !next.loadedDirty && !sameBytes(there, next.loaded);
    app.restoreSound(this.buffer, moved ? null : next.index, next.dirty);
  }

  get canUndo(): boolean {
    void app.rev;
    return app.editBuffer === this.buffer && (this.histories[this.side].canUndo || this.back.length > 0);
  }

  get canRedo(): boolean {
    void app.rev;
    return app.editBuffer === this.buffer && (this.histories[this.side].canRedo || this.forward.length > 0);
  }

  /** The setting's value when the sound was loaded or last stored. */
  loadedValue(id: string): number {
    void app.rev;
    return getParam(app.editBuffer === this.buffer ? this.loaded : app.editBuffer, def(id));
  }

  changed(id: string): boolean {
    return val(id) !== this.loadedValue(id);
  }

  edit(id: string, value: number, gesture?: number): void {
    this.editAll({ [id]: value }, id, gesture);
  }

  /** Changes several settings as one undo step. `key` names the control they came from. */
  editAll(values: Record<string, number>, key: string, gesture?: number): void {
    this.follow();
    const changes: Change[] = [];
    for (const [id, v] of Object.entries(values)) {
      const after = Math.max(0, Math.min(max(id), Math.round(v)));
      if (after !== val(id)) changes.push({ id, before: val(id), after });
    }
    if (!changes.length) return;
    this.forward = [];
    this.histories[this.side].record(changes, key, performance.now(), gesture);
    this.apply(changes.map((c) => [c.id, c.after]));
  }

  private apply(values: Values): void {
    for (const [id, v] of values) set(id)(v);
    this.seen = app.editBuffer.slice();
    this.settle();
  }

  /** EDITED is on while either side holds unsaved work, and goes out at the loaded sound. */
  private settle(): void {
    const parked = this.parked;
    // A side nobody has changed is only the sound as it was loaded, which is nothing to lose.
    if (parked && !sameBytes(parked, this.loaded) && !sameBytes(parked, this.original)) app.dirty = true;
    else if (this.isAsLoaded()) app.dirty = this.loadedDirty;
  }

  /** Back at the loaded sound, name included, with nothing else stored over its patch since. */
  private isAsLoaded(): boolean {
    const kept = app.currentIndex === null ? null : app.library.patches[app.currentIndex];
    return sameBytes(app.editBuffer, this.loaded) && (!kept || sameBytes(app.editBuffer, kept));
  }

  undo(): void {
    this.follow();
    const values = this.histories[this.side].undo();
    if (values) this.apply(values);
    else this.travel(this.back, this.forward);
  }

  redo(): void {
    this.follow();
    const values = this.histories[this.side].redo();
    if (values) this.apply(values);
    else this.travel(this.forward, this.back);
  }

  isFine(e: { shiftKey: boolean }): boolean {
    return e.shiftKey || this.fine;
  }

  /** Puts the last used setting back to its new-patch value. */
  resetCurrent(): void {
    if (this.current) this.edit(this.current, initial(this.current));
  }

  /** Copies LFO or ENV `from` onto the other of the pair. */
  copySection(kind: 'lfo' | 'env', from: 1 | 2): void {
    const source = `${kind}${from}`;
    const values: Record<string, number> = {};
    for (const p of PATCH_PARAMS) {
      if (p.id.startsWith(source)) values[p.id.replace(source, `${kind}${3 - from}`)] = val(p.id);
    }
    this.editAll(values, `copy ${source}`);
  }

  /** Switches to the other side. Side B starts as the sound as loaded. */
  compare(side: Side): void {
    this.follow();
    if (side === this.side) return;
    const next = this.parked ?? this.loaded;
    this.parked = app.editBuffer.slice();
    this.side = side;
    this.apply(PATCH_PARAMS.map((p) => [p.id, getParam(next, p)]));
  }

  /** Makes the other side the same as the one being heard. */
  copyAcross(): void {
    this.follow();
    this.parked = app.editBuffer.slice();
    this.histories[other(this.side)] = new History();
    this.settle();
  }

  /** The sound just written is the one to measure changes against. */
  private stored(sound: Uint8Array): void {
    this.follow();
    this.loaded = sound.slice();
    this.loadedDirty = false;
    this.settle();
  }
}
export const session = new Session();
