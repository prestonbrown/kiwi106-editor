// What a press on a slot key does: open the slot, or store in it after STORE, asking twice before
// anything is lost.

import { Confirm } from '../confirm.svelte';

export class SlotKeyPresses {
  /** STORE is down: the next slot pressed is stored in. */
  storing = $state(false);
  private readonly confirm = new Confirm();

  armed(slot: number): boolean {
    return this.confirm.armed(slot);
  }

  toggleStore(): void {
    this.confirm.disarm();
    this.storing = !this.storing;
  }

  /**
   * What to do now with `slot`; null while it waits for a second press. `current` is the slot on
   * screen, and `dirty` says it has changes that are not stored.
   */
  press(slot: number, current: number | null, dirty: boolean): 'open' | 'store' | null {
    // Its own slot is the one meant; another may hold something to keep, whatever its name.
    const loses = this.storing ? slot !== current : dirty;
    if (loses && !this.confirm.press(slot)) return null;
    this.confirm.disarm();
    if (!this.storing) return 'open';
    this.storing = false;
    return 'store';
  }
}
