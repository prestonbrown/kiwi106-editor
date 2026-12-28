import type { Write } from '../library.svelte';
import { patchLocation } from '../protocol/patch';
import { app } from '../state.svelte';
import { Confirm } from './confirm.svelte';

/** Writes every library change to its slot. Takes two presses: the first says what will be replaced. */
export class WriteAll {
  private readonly confirm = new Confirm();

  get armed(): boolean {
    return this.confirm.armed(app.library.changes);
  }

  /** The groups the changes land in, from 1. */
  get groups(): number[] {
    return [...new Set([...app.library.changes.keys()].map((i) => patchLocation(i).group))].sort((a, b) => a - b);
  }

  /** What to write, on the second press; null otherwise. */
  press(): Write[] | null {
    if (!app.client || app.jobRunning || !this.confirm.press(app.library.changes)) return null;
    return [...app.library.changes].sort(([a], [b]) => a - b).map(([index, data]) => ({ index, data }));
  }
}
