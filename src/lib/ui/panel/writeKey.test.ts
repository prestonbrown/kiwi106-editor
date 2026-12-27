import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });

async function open() {
  vi.resetModules();
  const { app } = await import('../../state.svelte');
  const { WriteKey } = await import('./writeKey.svelte');
  await app.connectDemo();
  await app.loadPatch(3);
  return { app, key: new WriteKey() };
}
let t: Awaited<ReturnType<typeof open>>;
beforeEach(async () => void (t = await open()));
afterEach(() => (t.app.disconnect(), vi.restoreAllMocks()));
const later = () => vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);

it('stores over the loaded patch on the second press', async () => {
  t.app.setPatchName('Mine');
  expect(await t.key.press()).toBe(false);
  expect(t.key.target).toBe(3);
  later();
  expect(await t.key.press()).toBe(true);
  expect([t.app.currentIndex, t.app.dirty, t.key.armed]).toEqual([3, false, false]);
});

it('stores in another place chosen in between, and leaves the loaded one', async () => {
  const before = await t.app.client!.getPatch(3);
  await t.app.loadPatch(3);
  t.app.setPatchName('Mine');
  await t.key.press();
  t.key.aim(200);
  later();
  expect(await t.key.press()).toBe(true);
  expect(t.app.currentIndex).toBe(200);
  const { getPatchName } = await import('../../protocol/patch');
  expect(getPatchName(await t.app.client!.getPatch(200)).trim()).toBe('Mine');
  expect(await t.app.client!.getPatch(3)).toEqual(before);
});

it('forgets the place when another sound is loaded, and ignores a double click', async () => {
  await t.key.press();
  expect(await t.key.press()).toBe(false);
  t.key.aim(200);
  await t.app.loadPatch(9);
  expect([t.key.armed, t.key.target]).toEqual([false, null]);
  t.key.aim(200);
  expect(t.key.armed).toBe(false);
});

it('waits for a place when no patch is loaded', async () => {
  t.app.currentIndex = null;
  await t.key.press();
  later();
  expect(await t.key.press()).toBe(false);
  expect(t.key.armed).toBe(true);
  t.key.aim(7);
  expect(await t.key.press()).toBe(true);
  expect(t.app.currentIndex).toBe(7);
});
