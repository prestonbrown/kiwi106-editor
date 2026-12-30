// Dragging patches, by mouse or finger: onto a slot, or onto a group key to open that group.

import { isTap } from '../../seq/gridDrag';
import type { Desk } from './desk.svelte';
import { type Spot, SYNTH } from './picking';

/** How long a finger rests before it starts choosing. */
const LONG_PRESS_MS = 500;
/** How long patches held over a group key wait before it opens. */
const OPEN_GROUP_MS = 500;

interface GroupKey {
  side: number;
  group: number;
}

export class PatchDrag {
  /** Where the pointer is, while patches are being dragged. */
  at = $state.raw<{ x: number; y: number; copy: boolean } | null>(null);
  /** The synth slot under the pointer. */
  over = $state<number | null>(null);
  /** The dragged patch was not chosen before the drag. */
  first = $state(false);
  private press: { spot: Spot; x: number; y: number; id: number } | null = null;
  private key: GroupKey | null = null;
  private opening: ReturnType<typeof setTimeout> | undefined;
  private holding: ReturnType<typeof setTimeout> | undefined;
  /** The click that follows a drag or a long press is not one. */
  private swallow = false;

  constructor(private readonly desk: Desk) {}

  down(e: PointerEvent, spot: Spot): void {
    this.swallow = false;
    // A file's empty slot holds nothing; a slot of the synth that is not read yet is read when it is moved.
    if (e.button !== 0 || (spot.source !== SYNTH && !this.desk.at(spot))) return;
    this.press = { spot, x: e.clientX, y: e.clientY, id: e.pointerId };
    if (e.pointerType !== 'touch' || this.desk.has(spot)) return;
    this.holding = setTimeout(() => {
      this.press = null;
      this.swallow = true;
      if (!this.desk.touching) this.desk.pickOne(spot);
      this.desk.touching = true;
    }, LONG_PRESS_MS);
  }

  /** False for the click that ends a drag. */
  clicked(): boolean {
    const real = !this.swallow;
    this.swallow = false;
    return real;
  }

  move(e: PointerEvent): void {
    const press = this.press;
    if (!press || e.pointerId !== press.id) return;
    if (!this.at) {
      const [dx, dy] = [e.clientX - press.x, e.clientY - press.y];
      if (isTap(dx, dy)) return;
      clearTimeout(this.holding);
      // A finger going up or down from a patch that is not chosen is scrolling the page.
      if (e.pointerType === 'touch' && !this.desk.has(press.spot) && Math.abs(dy) > Math.abs(dx)) return this.cancel();
      if (!this.desk.has(press.spot)) {
        this.first = this.desk.picked.ids.size === 0;
        this.desk.pickOne(press.spot);
      }
    }
    this.at = { x: e.clientX, y: e.clientY, copy: e.altKey };
    this.aim(e.clientX, e.clientY);
  }

  /** Alt pressed or let go during a drag. */
  alt(held: boolean): void {
    if (this.at) this.at = { ...this.at, copy: held };
  }

  private aim(x: number, y: number): void {
    const slot = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]');
    this.over = slot && Number(slot.dataset.source) === SYNTH && slot.dataset.drop !== 'no' ? Number(slot.dataset.slot) : null;
    // By place, not by what is on top: the marks over the panel's group keys take no clicks.
    const key = [...document.querySelectorAll<HTMLElement>('[data-group]')].find((el) => {
      const r = el.getBoundingClientRect();
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    });
    const next = key ? { side: Number(key.dataset.side), group: Number(key.dataset.group) } : null;
    if (next?.side === this.key?.side && next?.group === this.key?.group) return;
    clearTimeout(this.opening);
    this.key = next;
    if (next) this.opening = setTimeout(() => this.desk.show(next.side, next.group), OPEN_GROUP_MS);
  }

  up(e: PointerEvent): void {
    if (!this.press || e.pointerId !== this.press.id) return;
    const { at, over, key } = this;
    const { spot } = this.press;
    this.cancel();
    if (!at) return;
    this.swallow = true;
    // The click comes before the next task, if it comes at all.
    setTimeout(() => (this.swallow = false));
    // Let go where it was picked up, it stays.
    if (over !== null && spot.source === SYNTH && spot.index === over) return;
    if (over !== null) void this.desk.apply(this.desk.modeFor(at.copy || e.altKey), over);
    else if (key) {
      this.desk.show(key.side, key.group);
      this.desk.choosing = true;
    }
  }

  cancel(): void {
    clearTimeout(this.holding);
    clearTimeout(this.opening);
    this.press = null;
    this.key = null;
    this.at = null;
    this.over = null;
    this.first = false;
  }
}
