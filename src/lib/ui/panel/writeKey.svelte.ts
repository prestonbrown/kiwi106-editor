import { getPatchName } from '../../protocol/patch';
import { app } from '../../state.svelte';
import { ARMED_MS, DOUBLE_CLICK_MS } from '../confirm.svelte';

/** Once another place is chosen there is no hurry. */
const AIMED_MS = 15000;

interface Armed {
  /** The patch loaded when it was armed. */
  from: number | null;
  /** Where the sound goes: the loaded patch until another place is chosen. */
  target: number | null;
  buffer: Uint8Array;
  at: number;
}

/**
 * Stores the edit buffer. Takes two presses: the first arms it for a few seconds, for the patch showing then.
 * In between, `aim` can choose another place.
 */
export class WriteKey {
  private first = $state.raw<Armed | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  get armed(): boolean {
    void app.rev;
    return this.first !== null && this.first.from === app.currentIndex && this.first.buffer === app.editBuffer;
  }

  /** The place the next press stores to. */
  get target(): number | null {
    return this.armed ? this.first!.target : null;
  }

  /** The name of another patch that would be lost, where the library has read it. */
  get replaces(): string | null {
    const there = this.target === null || this.target === app.currentIndex ? null : app.library.patches[this.target];
    return there ? getPatchName(there).trim() : null;
  }

  aim(index: number): void {
    if (!this.armed) return;
    this.first = { ...this.first!, target: index };
    this.wait(AIMED_MS);
  }

  /** Stays armed while a place is being typed. */
  hold(): void {
    if (this.armed) clearTimeout(this.timer);
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.first = null;
  }

  private wait(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.first = null), ms);
  }

  /** Resolves to true once the patch is stored. */
  async press(): Promise<boolean> {
    // While a patch is on its way the display is about to change.
    if (!app.client || app.loading) return false;
    const now = performance.now();
    if (!this.armed) {
      this.first = { from: app.currentIndex, target: app.currentIndex, buffer: app.editBuffer, at: now };
      this.wait(ARMED_MS);
      return false;
    }
    const { target, at } = this.first!;
    if (target === null || now - at < DOUBLE_CLICK_MS) return false;
    this.cancel();
    try {
      return await app.storeEditBuffer(target);
    } catch (e) {
      app.fail(e);
      return false;
    }
  }
}
