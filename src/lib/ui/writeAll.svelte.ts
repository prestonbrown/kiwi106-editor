import { app } from '../state.svelte';
import { patchLocation } from '../protocol/patch';
import { Confirm } from './confirm.svelte';

const ARMED_MS = 4000;

/** Writes every imported patch over its slot. Takes two presses: the first says what will be replaced. */
export class WriteAll {
  private readonly confirm = new Confirm(ARMED_MS);

  get armed(): boolean {
    return this.confirm.armed(app.pending);
  }

  /** The groups the imported patches land in, from 1. */
  get groups(): number[] {
    return [...new Set([...app.pending.keys()].map((i) => patchLocation(i).group))].sort((a, b) => a - b);
  }

  /** What to write, on the second press; null otherwise. */
  press(): { index: number; data: Uint8Array }[] | null {
    if (!app.client || app.jobRunning || !this.confirm.press(app.pending)) return null;
    return [...app.pending].sort(([a], [b]) => a - b).map(([index, data]) => ({ index, data }));
  }
}
