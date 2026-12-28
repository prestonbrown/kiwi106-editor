// What the Library page has chosen and shows, and what its clicks, keys and drops do.

import { type Arrange, block } from '../../arrange';
import { PATCH_COUNT, PATCHES_PER_GROUP } from '../../protocol/patch';
import { toggled } from '../../seq/gridDrag';
import { app } from '../../state.svelte';
import { libraryJob } from '../libraryJob.svelte';
import { find, range, type Spot, SYNTH } from './picking';

/** A .syx file open on one side, to take patches from. */
export interface OpenedFile {
  name: string;
  patches: (Uint8Array | null)[];
}

interface Picked {
  source: number;
  ids: ReadonlySet<number>;
  /** Where a range starts. */
  anchor: number | null;
}

const TWO_KEY = 'kiwi106.libraryTwo';
/** The narrowest window that has room for two charts. */
const TWO_MIN_W = 1000;

const none = (): Picked => ({ source: SYNTH, ids: new Set(), anchor: null });

export class Desk {
  /** The group each chart shows, from 0. */
  groups = $state([0, 1]);
  /** The chart last used. */
  side = $state(0);
  files = $state.raw<readonly (OpenedFile | null)[]>([null, null]);
  wantsTwo = $state(localStorage.getItem(TWO_KEY) === '1');
  width = $state(window.innerWidth);
  picked = $state.raw<Picked>(none());
  /** What a drop, or the next slot clicked, does. */
  mode = $state<Arrange>('swap');
  /** SWAP or COPY is waiting for the slot to go to. */
  choosing = $state(false);
  /** A long press has begun choosing: taps add and remove. */
  touching = $state(false);
  query = $state('');

  readonly fits = $derived(this.width >= TWO_MIN_W);
  readonly two = $derived(this.wantsTwo && this.fits);
  readonly matches = $derived(this.query ? find((i) => app.library.at(i), PATCH_COUNT, this.query) : []);
  /** The chart that READ GROUP, EXPORT GROUP and IMPORT go by. */
  readonly synthSide = $derived(!this.two ? 0 : this.files[this.side] ? 1 - this.side : this.side);
  readonly group = $derived(this.groups[this.synthSide]);
  /** The one slot of the synth that is chosen, if just one is. */
  readonly single = $derived(this.picked.source === SYNTH && this.picked.ids.size === 1 ? [...this.picked.ids][0] : null);

  toggleTwo(): void {
    this.wantsTwo = !this.wantsTwo;
    localStorage.setItem(TWO_KEY, this.wantsTwo ? '1' : '0');
    if (this.wantsTwo) this.groups[1] = (this.groups[0] + 1) % 8;
    else {
      this.side = 0;
      if (this.picked.source !== SYNTH) this.clear();
    }
  }

  at({ source, index }: Spot): Uint8Array | null {
    return source === SYNTH ? app.library.at(index) : (this.files[source]?.patches[index] ?? null);
  }

  has({ source, index }: Spot): boolean {
    return this.picked.source === source && this.picked.ids.has(index);
  }

  clear(): void {
    this.picked = none();
    this.choosing = false;
    this.touching = false;
  }

  pickOne({ source, index }: Spot): void {
    this.picked = { source, ids: new Set([index]), anchor: index };
  }

  toggle({ source, index }: Spot): void {
    const ids = this.picked.source === source ? this.picked.ids : new Set<number>();
    this.picked = { source, ids: toggled(ids, index), anchor: index };
  }

  /** Chooses from the anchor to `to`, going by the order the slots are listed in. */
  stretch({ source, index }: Spot, order: readonly number[]): void {
    const anchor = this.picked.source === source ? (this.picked.anchor ?? index) : index;
    this.picked = { source, ids: new Set(range(order, anchor, index)), anchor };
  }

  /** True when the click is to load and play the patch. */
  click(spot: Spot, keys: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, order: readonly number[]): boolean {
    if (spot.source !== SYNTH) this.side = spot.source;
    if (this.choosing && spot.source === SYNTH) void this.apply(this.mode, spot.index);
    else if (keys.shiftKey) this.stretch(spot, order);
    else if (keys.ctrlKey || keys.metaKey || this.touching) this.toggle(spot);
    else {
      this.pickOne(spot);
      return true;
    }
    return false;
  }

  /** What a drop or a chosen slot does: a file's patches can only be copied. */
  modeFor(copy: boolean): Arrange {
    return copy || this.picked.source !== SYNTH ? 'copy' : this.mode;
  }

  /** Swaps or copies the chosen patches to the slots from `at`, which are then the chosen ones. */
  async apply(mode: Arrange, at: number): Promise<void> {
    const { source } = this.picked;
    const ids = [...this.picked.ids].sort((a, b) => a - b);
    this.choosing = false;
    this.touching = false;
    if (!ids.length || app.synthBusy) return;
    let targets = block(ids.length, at);
    try {
      if (source === SYNTH) {
        if (!(await app.library.rearrange(mode, ids, at, libraryJob))) return;
      } else {
        const patches = ids.map((index) => this.at({ source, index })).filter((p) => p !== null);
        targets = block(patches.length, at);
        if (!(await app.library.put(new Map(targets.map((target, i) => [target, patches[i]])), libraryJob))) return;
      }
    } catch (e) {
      app.fail(e);
      return;
    }
    this.pickAll(targets);
  }

  private pickAll(slots: readonly number[]): void {
    this.picked = { source: SYNTH, ids: new Set(slots), anchor: slots[0] ?? null };
  }

  /**
   * Copies the chosen patches of a file to the same numbers in a group. If two have the same number, in
   * different groups of the file, they all go in a row from the start of the group.
   */
  async copyToGroup(group: number): Promise<void> {
    const { source, ids } = this.picked;
    const first = group * PATCHES_PER_GROUP;
    const placed = new Map([...ids].flatMap((index) => {
      const patch = this.at({ source, index });
      return patch ? [[first + (index % PATCHES_PER_GROUP), patch] as const] : [];
    }));
    if (placed.size < [...ids].filter((index) => this.at({ source, index })).length) return this.apply('copy', first);
    if (app.synthBusy) return;
    try {
      if (await app.library.put(placed, libraryJob)) this.pickAll([...placed.keys()].sort((a, b) => a - b));
    } catch (e) {
      app.fail(e);
    }
  }

  show(side: number, group: number): void {
    this.query = '';
    this.side = side;
    this.groups[side] = group;
  }

  openFile(side: number, file: OpenedFile | null): void {
    this.files = this.files.with(side, file);
    if (this.picked.source === side) this.clear();
    const first = file?.patches.findIndex((p) => p !== null) ?? -1;
    if (first >= 0) this.groups[side] = Math.floor(first / PATCHES_PER_GROUP);
  }
}
