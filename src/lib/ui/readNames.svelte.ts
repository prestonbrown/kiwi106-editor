import { app } from '../state.svelte';

/** The key that reads all pattern and sequence names, and cancels while they are being read. */
export const readNames = {
  get reading(): boolean {
    return app.namesProgress !== null;
  },
  get disabled(): boolean {
    return !this.reading && !app.canReadNames;
  },
  /** Why it is off, when that is something to act on. */
  get why(): string | undefined {
    return app.savedBuffers && !this.reading ? 'Restore or discard the saved edits first' : undefined;
  },
  press(): void {
    if (this.reading) app.cancelSlotNames();
    else void app.readSlotNames();
  },
};
