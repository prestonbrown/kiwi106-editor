import { app } from '../../state.svelte';

const ARMED_MS = 4000;
/** A second press sooner than this is a double-click, which stores nothing. */
const DOUBLE_CLICK_MS = 400;

interface Armed {
  index: number;
  buffer: Uint8Array;
  at: number;
}

/**
 * Stores the edit buffer over the loaded patch. Takes two presses: the first arms it for a few seconds,
 * for the patch showing then.
 */
export class WriteKey {
  private first = $state.raw<Armed | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  get armed(): boolean {
    void app.rev;
    return this.first !== null && this.first.index === app.currentIndex && this.first.buffer === app.editBuffer;
  }

  /** Resolves to true once the patch is stored. */
  async press(): Promise<boolean> {
    const index = app.currentIndex;
    // While a patch is on its way the display is about to change.
    if (index === null || app.loading) return false;
    const now = performance.now();
    if (!this.armed) {
      clearTimeout(this.timer);
      this.first = { index, buffer: app.editBuffer, at: now };
      this.timer = setTimeout(() => (this.first = null), ARMED_MS);
      return false;
    }
    if (now - this.first!.at < DOUBLE_CLICK_MS) return false;
    this.first = null;
    try {
      return await app.storeEditBuffer(index);
    } catch (e) {
      app.fail(e);
      return false;
    }
  }
}
