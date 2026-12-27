import { getParam, newPatch } from '../../protocol/patch';
import { def } from '../patchValues.svelte';

const INIT = newPatch();

/** The setting in a new patch, which is what a double-click goes back to. */
export const initial = (id: string) => getParam(INIT, def(id));
