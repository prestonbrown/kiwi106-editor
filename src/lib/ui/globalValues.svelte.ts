import { GLOBAL_PARAM_BY_ID } from '../protocol/global';
import { getParam, paramMax } from '../protocol/patch';
import { app } from '../state.svelte';

// Reads and writes the synth's global settings by id, for controls. The patch's settings are in patchValues.

const def = (id: string) => GLOBAL_PARAM_BY_ID.get(id)!;
export const max = (id: string) => paramMax(def(id));

export function val(id: string): number {
  void app.rev;
  return getParam(app.globals, def(id));
}

export const set = (id: string) => (v: number) => app.setGlobalParam(def(id), v);
export const toggle = (id: string) => () => set(id)(1 - val(id));
