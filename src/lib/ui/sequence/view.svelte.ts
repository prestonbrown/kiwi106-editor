// How the grid is shown and what is chosen on it: nothing here belongs to the sequence.

import { stepsPerBeat } from '../../protocol/timing';
import { val } from '../patchValues.svelte';
import { STEP_SETTINGS } from '../../seq/stepSettings';

const KEY = 'kiwi106.seqView';
export const ZOOMS = [16, 32, 64, 124] as const;

export const SCALES: readonly { name: string; steps: readonly number[] }[] = [
  { name: 'No scale', steps: [] },
  { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
];

interface Kept {
  zoom: number;
  scale: number;
  root: number;
  setting: string;
}

function kept(): Partial<Kept> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

class SequenceView {
  zoom = $state(32);
  /** Index in SCALES. */
  scale = $state(0);
  root = $state(9);
  /** The setting shown in the lane of changes. */
  setting = $state<string>(STEP_SETTINGS[0].id);
  /** A tap or a drag chooses notes instead of drawing them. */
  selecting = $state(false);

  constructor() {
    const k = kept();
    if (ZOOMS.some((z) => z === k.zoom)) this.zoom = k.zoom!;
    if (k.scale !== undefined && SCALES[k.scale]) this.scale = k.scale;
    if (k.root !== undefined && k.root >= 0 && k.root < 12) this.root = k.root;
    if (STEP_SETTINGS.some((s) => s.id === k.setting)) this.setting = k.setting!;
  }

  save(): void {
    const { zoom, scale, root, setting } = this;
    localStorage.setItem(KEY, JSON.stringify({ zoom, scale, root, setting } satisfies Kept));
  }

  inScale(note: number): boolean {
    return SCALES[this.scale].steps.includes((note - this.root + 120) % 12);
  }

  /** Steps between the beat lines: a beat, or a single step where that is longer. */
  get beatSteps(): number {
    return Math.max(1, Math.round(stepsPerBeat(val('seqClockDivide'))));
  }
}

export const view = new SequenceView();
