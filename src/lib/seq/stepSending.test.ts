import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cmd } from '../protocol/sysex';
import { getParam, PATCH_PARAM_BY_ID } from '../protocol/patch';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });

const def = (id: string) => PATCH_PARAM_BY_ID.get(id)!;
const settled = () => new Promise((r) => setTimeout(r, 60));
const values = (entries: Record<string, number>) => new Map(Object.entries(entries));

async function demo() {
  vi.resetModules();
  stored.clear();
  const { app } = await import('../state.svelte');
  await app.connectDemo();
  const kiwi = app.demoSynth!;
  return { app, kiwi, on: (id: string) => getParam(kiwi.editBuffer, def(id)) };
}
let s: Awaited<ReturnType<typeof demo>>;
beforeEach(async () => void (s = await demo()));
afterEach(() => s.app.disconnect());

it('keeps two step settings that share a byte from undoing each other', async () => {
  const flip = (id: string) => 1 - getParam(s.app.editBuffer, def(id));
  const env = flip('vcfEnvSelect');
  const lfo = flip('vcfLfoSelect');
  s.app.setStepValues(values({ vcfEnvSelect: env, vcfLfoSelect: lfo }));
  await settled();
  expect([s.on('vcfEnvSelect'), s.on('vcfLfoSelect')]).toEqual([env, lfo]);
  s.app.setStepValues(values({ vcfLfoSelect: lfo }));
  await settled();
  expect([s.on('vcfEnvSelect'), s.on('vcfLfoSelect')]).toEqual([1 - env, lfo]);
});

describe('a step value that changes while the synth is busy', () => {
  type App = Awaited<ReturnType<typeof demo>>['app'];
  it.each<[string, (app: App) => Promise<unknown>]>([
    ['a patch loads', (app) => app.loadPatch(7)],
    ['a sound is stored', (app) => app.storeEditBuffer(3)],
    ['a backup job runs', (app) => app.slotJob(async (client) => (await client.getPatch(7), null))],
  ])('waits while %s, and only the newest goes out', async (_, job) => {
    const out: { step: boolean; value: number }[] = [];
    s.app.client!.onTraffic((dir, b) => dir === 'out' && b[0] === 0xf0 && out.push({ step: b[7] === Cmd.PatchParam && b[8] === def('vcfCutoff').offset, value: (b[9] << 7) | b[10] }));
    const running = job(s.app);
    for (const vcfCutoff of [900, 1200, 1500]) s.app.setStepValues(values({ vcfCutoff }));
    await running;
    await settled();
    // Step values only after the last message of the job, and no value that was overtaken.
    const first = out.findIndex((m) => m.step);
    const after = first < 0 ? [] : out.slice(first);
    expect(after.every((m) => m.step && m.value === 1500)).toBe(true);
    expect(out.length - after.length).toBeGreaterThan(0);
    expect(s.on('vcfCutoff')).toBe(1500);
  });
});
