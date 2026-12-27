import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getPatchName, newPatch } from '../protocol/patch';
import { buildEditBufferSyx } from '../protocol/syxfile';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const { app } = await import('../state.svelte');
const { openDemo } = await import('./openSound');

const fetched = vi.fn(async () => new Response(buildEditBufferSyx(newPatch('Gated Pad')).slice().buffer));

beforeEach(() => {
  vi.stubGlobal('location', new URL('https://example.org/editor/app/?demo'));
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  app.disconnect();
  app.error = '';
  fetched.mockClear();
});

it('loads the sound a link names into the demo synth', async () => {
  await openDemo('../learn/sysex/gated-pad.syx');
  expect(getPatchName(app.editBuffer)).toBe('Gated Pad');
  expect(app.demo).toBe(true);
});

it('does not fetch a sound from another site', async () => {
  await openDemo('https://elsewhere.example/x.syx');
  expect(fetched).not.toHaveBeenCalled();
  expect(app.error).toContain('another site');
});

it('says so when the file is missing', async () => {
  fetched.mockResolvedValueOnce(new Response('', { status: 404 }));
  await openDemo('gone.syx');
  expect(app.error).toContain('/editor/app/gone.syx');
});
