import { app } from '../state.svelte';
import { val } from './patchValues.svelte';

/** Reading loads each stored sequence, which would be heard. */
const playing = () => val('seqEnable') === 1;

/** The key that reads all pattern and sequence names, and cancels while they are being read. */
export const readNames = {
  get reading(): boolean {
    return app.namesProgress !== null;
  },
  get disabled(): boolean {
    return !readNames.reading && (!app.canReadNames || playing());
  },
  /** Why it is off, when that is something to act on. */
  get why(): string | undefined {
    if (readNames.reading) return undefined;
    if (app.savedBuffers) return 'Restore or discard the saved edits first';
    return playing() ? 'Stop the sequence first' : undefined;
  },
  press(): void {
    if (readNames.reading) app.cancelSlotNames();
    else void app.readSlotNames();
  },
};
