// The patches in the synth's memory as they have been read, and the changes to them that are not on the
// synth yet. Imports, swaps and copies only change that layer; `write` is what sends it.

import { arrange, type Arrange } from './arrange';
import { PROTECT_ON, readSurely, writeBackup } from './midi/backup';
import type { KiwiClient } from './midi/client';
import { sameBytes } from './midi/slotNames';
import { emptyBackup } from './protocol/backup';
import { PATCH_COUNT, patchNumber } from './protocol/patch';

/** What the library needs from the app, asked for when it is used. */
export interface LibraryHost {
  client(): KiwiClient | null;
  /** A long job is under way. */
  jobRunning(): boolean;
  /** Runs a job that loads patches, with nothing else using the synth. */
  exclusive(work: () => Promise<void>): Promise<void>;
  /** Has the synth play the sound on screen again, after a job that loaded others into it. */
  putBack(): Promise<void>;
  /** This slot has been written, and holds `data`; null if that is unknown. */
  rewritten(index: number, data: Uint8Array | null): void;
  clearError(): void;
  fail(e: unknown): void;
}

/** A job's progress on screen, and its STOP key. */
export interface Job {
  start(doing: string): void;
  progress: number;
  readonly canceled: boolean;
  end(): void;
}

export interface Write {
  index: number;
  data: Uint8Array;
}

type Layer = ReadonlyMap<number, Uint8Array>;

/** Patches read between two updates of the screen. */
const SHOW_EVERY = 8;
/** Slot numbers a failed WRITE names on screen; the rest are counted. */
const SLOTS_NAMED = 6;

function slotList(indexes: number[]): string {
  const named = indexes.slice(0, SLOTS_NAMED).map(patchNumber);
  const more = indexes.length - named.length;
  return named.join(', ') + (more ? ` and ${more} more` : '');
}

export class Library {
  /** What was read from the synth, by slot. */
  patches = $state.raw<(Uint8Array | null)[]>(Array(PATCH_COUNT).fill(null));
  /** Patches that are to go to their slots and are not on the synth. They outlast a connection. */
  changes = $state.raw<Layer>(new Map());
  /** The layer as it was before each step that UNDO can take back. */
  private history = $state.raw<readonly Layer[]>([]);
  /** What changed slots held when they were changed, where that is no longer what `patches` says. */
  private expected: Layer = new Map();
  /** The changes put by while the demo is open. */
  private aside = $state.raw<{ changes: Layer; expected: Layer }>({ changes: new Map(), expected: new Map() });

  constructor(private readonly host: LibraryHost) {}

  /** What a slot shows: the change waiting to be written, or the patch read. */
  at(index: number): Uint8Array | null {
    return this.changes.get(index) ?? this.patches[index];
  }

  /** Closing now would lose changes. */
  get unsaved(): boolean {
    return this.changes.size > 0 || this.aside.changes.size > 0;
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  /** What was read belongs to a synth that is gone. */
  forget(): void {
    const held = [...this.changes.keys()].flatMap((i): [number, Uint8Array][] => (this.patches[i] ? [[i, this.patches[i]!]] : []));
    this.expected = new Map([...held, ...this.expected]);
    this.patches = Array(PATCH_COUNT).fill(null);
  }

  /** The synth's slots hold these. */
  holds(read: Layer): void {
    for (const [index, now] of read) {
      const before = this.patches[index] ?? this.expected.get(index);
      if (!this.changes.has(index) || !before || sameBytes(before, now)) continue;
      this.follow(index, before, now);
      if (!this.expected.has(index)) this.expected = new Map([...this.expected, [index, before]]);
    }
    this.patches = this.patches.map((p, i) => read.get(i)?.slice() ?? p);
    this.changes = this.unlike(this.changes);
  }

  /**
   * A slot turned out to hold another patch than thought. Changes that move its patch elsewhere move this
   * one, unless the old one is also in another slot, which may be where they got it.
   */
  private follow(index: number, before: Uint8Array, now: Uint8Array): void {
    if (this.patches.some((p, i) => i !== index && p && sameBytes(p, before))) return;
    this.changes = new Map([...this.changes].map(([i, data]) => [i, sameBytes(data, before) ? now.slice() : data]));
  }

  /** A patch has been stored in this slot, in place of any change waiting for it. */
  drop(index: number): void {
    // An earlier layer is no way back once the synth's memory has changed: it would lose what is only here.
    this.history = [];
    if (!this.changes.has(index)) return;
    const next = new Map(this.changes);
    next.delete(index);
    this.changes = next;
  }

  /** `layer` without the changes that put back what the slot holds. */
  private unlike(layer: Layer): Layer {
    const kept = [...layer].filter(([i, data]) => !this.patches[i] || !sameBytes(data, this.patches[i]!));
    return kept.length === layer.size ? layer : new Map(kept);
  }

  /** Adds to the layer, as one step for UNDO. */
  add(patches: Layer): void {
    const next = this.unlike(new Map([...this.changes, ...patches]));
    const same = next.size === this.changes.size && [...next].every(([i, data]) => this.changes.has(i) && sameBytes(data, this.changes.get(i)!));
    if (same) return;
    // What a slot held counts from its first change.
    this.expected = new Map([...this.expected].filter(([i]) => this.changes.has(i)));
    this.history = [...this.history, this.changes];
    this.changes = next;
  }

  undo(): void {
    const before = this.history.at(-1);
    if (!before) return;
    this.history = this.history.slice(0, -1);
    this.changes = this.unlike(before);
  }

  /** One step for UNDO too: after a WRITE that stopped halfway, a patch may be left only here. */
  discard(): void {
    if (!this.changes.size) return;
    this.history = [...this.history, this.changes];
    this.changes = new Map();
  }

  /** Puts the changes by while the demo synth is open. */
  setAside(): void {
    this.aside = { changes: this.changes, expected: this.expected };
    this.changes = new Map();
    this.expected = new Map();
    this.history = [];
  }

  /** Back from the demo: its changes go, and those put by return. */
  bringBack(): void {
    ({ changes: this.changes, expected: this.expected } = this.aside);
    this.aside = { changes: new Map(), expected: new Map() };
    this.history = [];
  }

  /**
   * Swaps or copies the patches of the slots in `from` to the slots from `at`, reading those not read
   * yet. False if nothing was done, for want of a slot that could not be read.
   */
  async rearrange(mode: Arrange, from: Iterable<number>, at: number, job: Job): Promise<boolean> {
    const moves = arrange(mode, from, at);
    if (!(await this.ready([...moves.keys(), ...moves.values()], job))) return false;
    this.add(new Map([...moves].map(([target, source]) => [target, this.at(source)!.slice()])));
    return true;
  }

  /** Copies patches from elsewhere to these slots, as `rearrange` does. */
  async put(patches: Layer, job: Job): Promise<boolean> {
    if (!(await this.ready([...patches.keys()], job))) return false;
    this.add(new Map([...patches].map(([target, patch]) => [target, patch.slice()])));
    return true;
  }

  /** Reads what is not yet known of these slots, so that none is replaced unseen. False if they stay unknown. */
  private async ready(slots: number[], job: Job): Promise<boolean> {
    const unread = [...new Set(slots)].filter((i) => !this.patches[i]).sort((a, b) => a - b);
    if (!unread.length) return true;
    if (!this.host.client()) {
      if (slots.every((i) => this.at(i))) return true;
      this.host.fail(new Error('Connect the Kiwi-106 to read those patches first'));
      return false;
    }
    await this.read(unread, job);
    return unread.every((i) => this.patches[i]);
  }

  /** Reads these slots from the synth, showing them as they arrive, until the job is canceled. */
  async read(slots: readonly number[], job: Job): Promise<void> {
    const client = this.host.client();
    if (!client || this.host.jobRunning()) return;
    job.start('Reading');
    await this.host.exclusive(async () => {
      let read = new Map<number, Uint8Array>();
      try {
        for (let n = 0; n < slots.length && !job.canceled && this.host.client() === client; n++) {
          read.set(slots[n], await client.getPatch(slots[n]));
          job.progress = (n + 1) / slots.length;
          if (read.size === SHOW_EVERY && this.host.client() === client) {
            this.holds(read);
            read = new Map();
          }
        }
      } catch (e) {
        this.host.fail(e);
      } finally {
        if (this.host.client() === client) {
          this.holds(read);
          await this.host.putBack().catch((e) => this.host.fail(e));
        } else this.host.fail(new Error('Connection changed: reading stopped'));
      }
    });
    job.end();
  }

  /**
   * The slots that no longer hold what the changes were made from: a patch was stored at the synth since,
   * or a reply was misread. Null if canceled.
   */
  private async stale(client: KiwiClient, slots: readonly number[], job: Job): Promise<number[] | null> {
    const differ = new Map<number, Uint8Array>();
    const known = slots.filter((i) => this.expected.get(i) ?? this.patches[i]);
    for (const [n, i] of known.entries()) {
      if (job.canceled || this.host.client() !== client) return null;
      const before = (this.expected.get(i) ?? this.patches[i])!;
      if (!sameBytes(await client.getPatch(i), before)) {
        const now = await readSurely(client, 'patch', i);
        if (!now) throw new Error(`No good answer about ${patchNumber(i)}. Nothing was written.`);
        if (!sameBytes(now, before)) differ.set(i, now);
      }
      job.progress = (n + 1) / known.length;
    }
    if (job.canceled || this.host.client() !== client) return null;
    this.holds(differ);
    this.expected = new Map([...this.expected].filter(([i]) => !differ.has(i)));
    return [...differ.keys()];
  }

  /**
   * Stores each patch over its slot, as given at the call, until the job is canceled, reading each back.
   * A slot that took leaves the layer. Nothing is stored if a slot has changed since it was read. The synth then plays the sound on screen.
   */
  async write(writes: readonly Write[], job: Job): Promise<void> {
    const client = this.host.client();
    if (!client || this.host.jobRunning()) return;
    const backup = emptyBackup();
    for (const { index, data } of writes) backup.patch.set(index, data.slice());
    this.host.clearError();
    job.start('Checking');
    await this.host.exclusive(async () => {
      const current: [number, Uint8Array | null][] = [];
      const failed: number[] = [];
      const unchecked: number[] = [];
      try {
        const stale = await this.stale(client, writes.map((w) => w.index), job);
        if (this.host.client() !== client) throw new Error('Connection changed: nothing was written');
        if (stale?.length) {
          this.host.fail(new Error(`Changed on the synth since it was read: ${slotList(stale)}. Nothing was written. Check the changes, then WRITE again.`));
        }
        if (!stale || stale.length) return void (await this.host.putBack());
        job.start('Writing');
        // From here an earlier layer is no way back: it could drop a patch that by then is only in this one.
        this.history = [];
        const result = await writeBackup(client, backup, ['patch'], {
          canceled: () => job.canceled || this.host.client() !== client,
          progress: (done, total) => (job.progress = done / total),
          wrote: (_, index, { stored, ok }) => {
            if (this.host.client() === client) {
              const before = this.patches[index];
              // Without an answer nobody knows what the slot holds.
              this.patches = this.patches.with(index, stored?.slice() ?? null);
              if (!stored || !before || !sameBytes(stored, before)) current.push([index, stored?.slice() ?? null]);
            }
            this.expected = new Map([...this.expected].filter(([i]) => i !== index));
            if (!stored) return void unchecked.push(index);
            if (!ok) return void failed.push(index);
            this.drop(index);
          },
        });
        if (this.host.client() !== client) throw new Error('Connection changed: not all patches were written');
        if (result.stopped === 'protected') this.host.fail(new Error(PROTECT_ON));
        else if (failed.length || unchecked.length) {
          const parts = [failed.length && `Not stored: ${slotList(failed)}.`, unchecked.length && `No answer about: ${slotList(unchecked)}.`];
          this.host.fail(new Error(parts.filter(Boolean).join(' ')));
        }
      } catch (e) {
        this.host.fail(e);
      }
      if (this.host.client() !== client) return;
      for (const [index, data] of current) this.host.rewritten(index, data);
      await this.host.putBack().catch((e) => this.host.fail(e));
    });
    job.end();
  }
}
