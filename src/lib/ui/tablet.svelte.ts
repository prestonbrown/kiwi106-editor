// A tablet worked with fingers. The pages that flow lay themselves out at their real size there, instead of
// shrinking the drawn panel to the window.

import { MediaQuery } from 'svelte/reactivity';

export const tablet = new MediaQuery('(pointer: coarse) and (min-width: 744px) and (max-width: 1400px)');
