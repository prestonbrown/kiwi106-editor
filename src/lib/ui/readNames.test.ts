import { expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });

it('stops a read under way, however the button calls it', async () => {
  const { app } = await import('../state.svelte');
  const { readNames } = await import('./readNames.svelte');
  const stop = vi.spyOn(app, 'cancelSlotNames');
  app.namesProgress = 3;
  const { press } = readNames;
  press();
  expect(stop).toHaveBeenCalledOnce();
});
