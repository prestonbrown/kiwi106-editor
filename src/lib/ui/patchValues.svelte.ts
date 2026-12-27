import { getParam, PATCH_PARAM_BY_ID, paramMax } from '../protocol/patch';
import { app } from '../state.svelte';

// Reads and writes edit-buffer parameters by id, for the panel's controls.

export const def = (id: string) => PATCH_PARAM_BY_ID.get(id)!;
export const max = (id: string) => paramMax(def(id));

export function val(id: string): number {
  void app.rev;
  return getParam(app.editBuffer, def(id));
}

export const set = (id: string) => (v: number) => app.setPatchParam(def(id), v);
export const toggle = (id: string) => () => set(id)(1 - val(id));
/** Steps a multi-way setting to its next value, wrapping at the end. */
export const cycle = (id: string) => () => set(id)((val(id) + 1) % (max(id) + 1));

export type PanelPage = 1 | 2 | 3;

/** Page 1 edits LFO 1 and ENV 1; pages 2 and 3 edit LFO 2 and ENV 2, as on the synth. */
class PanelPages {
  page = $state<PanelPage>(1);
  readonly slot = $derived<1 | 2>(this.page === 1 ? 1 : 2);
}
export const panel = new PanelPages();
