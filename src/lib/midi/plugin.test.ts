import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { saveFile } from '../ui/download';
import { type HostedApp, joinPlugin, pluginPorts } from './plugin';

/** The C++ side as the page sees it: events both ways, and functions that answer. */
class FakePlugin {
  private listeners = new Map<string, Set<(payload: unknown) => void>>();
  events: [string, unknown][] = [];
  functions: Record<string, (...args: unknown[]) => unknown> = {};

  addEventListener(event: string, listener: (payload: unknown) => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return [event, listener];
  }
  removeEventListener([event, listener]: [string, (payload: unknown) => void]) {
    this.listeners.get(event)?.delete(listener);
  }
  emitEvent(event: string, payload: unknown) {
    if (event !== '__juce__invoke') return void this.events.push([event, payload]);
    const { name, params, resultId } = payload as { name: string; params: unknown[]; resultId: number };
    const result = this.functions[name](...params);
    queueMicrotask(() => this.tell('__juce__complete', { promiseId: resultId, result }));
  }
  tell(event: string, payload: unknown) {
    for (const l of [...(this.listeners.get(event) ?? [])]) l(payload);
  }
}

// One for the whole file: the page's own is there from start to end too.
const plugin = new FakePlugin();
const ports = { inputs: ['Kiwi out', 'Through'], outputs: ['Kiwi in', 'Through'], input: 'Kiwi out', output: 'Kiwi in', shared: false };

beforeEach(() => {
  vi.stubGlobal('__JUCE__', { backend: plugin });
  plugin.events = [];
  plugin.functions = { kiwiPorts: () => ports, kiwiOpen: () => true };
});
afterEach(() => vi.unstubAllGlobals());

const fakeApp = () => {
  const notes: [number | null, boolean][] = [];
  return { notes, status: 'connected', synthShared: false, trackPlayed: (n: number | null, on: boolean) => notes.push([n, on]), onMove: () => {}, onShownSound: () => {} } as unknown as HostedApp & { notes: typeof notes };
};

test("the track's notes arrive as on and off, whichever way the host ends them", () => {
  const app = fakeApp();
  joinPlugin(app);
  plugin.tell('kiwiPlayed', [
    [0x90, 60, 100],
    [0x93, 64, 1],
    [0x80, 60, 0],
    [0x93, 64, 0],
  ]);
  plugin.tell('kiwiPlayed', [[0xb0, 123, 0]]);
  expect(app.notes).toEqual([
    [60, true],
    [64, true],
    [60, false],
    [64, false],
    [null, false],
  ]);
});

test('every port can be picked, also while the plugin is on a synth', async () => {
  const midi = pluginPorts();
  expect((await midi.list()).outputs.map((p) => p.name)).toEqual(['Kiwi in', 'Through']);
  expect(await midi.inUse!()).toEqual({ input: 'Kiwi out', output: 'Kiwi in' });
});

test('a pair that did not answer is given back, and no longer heard', async () => {
  const transport = await pluginPorts().open('Through', 'Through', () => {});
  const heard: Uint8Array[] = [];
  transport.onMessage((m) => heard.push(m));
  transport.close();
  expect(plugin.events).toEqual([['kiwiStopTrying', null]]);
  plugin.tell('kiwiReceive', [0xf0, 0xf7]);
  expect(heard).toEqual([]);
});

test('says that another copy plays the same synth', async () => {
  const app = fakeApp();
  plugin.functions.kiwiPorts = () => ({ ...ports, shared: true });
  joinPlugin(app);
  await vi.waitFor(() => expect(app.synthShared).toBe(true));
});

test('a saved file is reported as the plugin tells it', async () => {
  const save = (result: unknown) => {
    plugin.functions.kiwiSave = () => result;
    return saveFile(Uint8Array.of(1), 'a.syx');
  };
  expect(await save({ path: '/music/a.syx' })).toBe('Saved: /music/a.syx');
  expect(await save({ canceled: '' })).toBe('Not saved: canceled');
  await expect(save({ error: 'No space left' })).rejects.toThrow('No space left');
});
