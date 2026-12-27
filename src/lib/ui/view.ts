export type PanelView = 'full' | 'medium' | 'essential' | 'modern';

export const VIEWS: { id: PanelView; label: string; hint: string }[] = [
  { id: 'essential', label: 'Essential', hint: 'Sound controls and patch keys' },
  { id: 'medium', label: 'Medium', hint: 'Sound controls, patch keys and extra settings' },
  { id: 'full', label: 'Full', hint: 'The whole synth with its keys, and extra settings' },
  { id: 'modern', label: 'Modern', hint: 'Every setting on one flat page' },
];

const asView = (v: string | null) => VIEWS.find((x) => x.id === v)?.id;

/** The view asked for in the address, else the one chosen before, else Modern. */
export function initialView(asked: string | null, saved: string | null): PanelView {
  return asView(asked) ?? asView(saved) ?? 'modern';
}
