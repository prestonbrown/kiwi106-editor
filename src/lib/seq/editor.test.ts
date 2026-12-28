import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { decodePattern, decodeSequence, type SeqStep } from '../protocol/sequence';
import type { Note } from './notes';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });

const n = (step: number, note: number, length = 1, more: Partial<Note> = {}): Note => ({ step, note, length, level: 100, slide: false, ...more });
const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 10 });

async function open() {
  vi.resetModules();
  stored.clear();
  const { app } = await import('../state.svelte');
  const { SequenceEditor } = await import('./editor.svelte');
  const { place } = await import('./notes');
  const { PATCH_PARAM_BY_ID, getParam } = await import('../protocol/patch');
  await app.connectDemo();
  const editor = new SequenceEditor();
  await editor.connect();
  const kiwi = app.demoSynth!;
  const held = () => decodeSequence(kiwi.sequenceEdit);
  const keys = () => held().steps.map((s: SeqStep) => s.notes.filter(Boolean));
  const cutoff = () => getParam(kiwi.editBuffer, PATCH_PARAM_BY_ID.get('vcfCutoff')!);
  return { app, editor, kiwi, held, keys, cutoff, place, def: (id: string) => PATCH_PARAM_BY_ID.get(id)! };
}
let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => void (s = await open()));
afterEach(() => s.app.disconnect());

it('opens a stored sequence and stores it in another slot', async () => {
  await s.editor.open('sequence', 0);
  expect(s.editor.name).toBe('Night Ferry');
  expect(s.editor.notes.length).toBeGreaterThan(0);
  expect(s.editor.dirty).toBe(false);
  s.editor.rename('Day Ferry');
  expect(await s.editor.store('sequence', 5)).toBe(true);
  expect(s.app.storedNames.sequence[5]).toBe('Day Ferry');
  expect([s.editor.dirty, s.editor.slot]).toEqual([false, 5]);
  await s.editor.open('sequence', 0);
  expect(s.editor.name).toBe('Night Ferry');
});

it('sends each edit to the synth, undone and redone', async () => {
  s.editor.replace([n(0, 40, 2), n(2, 47)], 4, 'Mine');
  await until(() => expect(s.keys()).toEqual([[40], [40], [47], []]));
  s.editor.edit([...s.editor.notes, n(3, 52)]);
  await until(() => expect(s.keys()[3]).toEqual([52]));
  s.editor.undo();
  await until(() => expect(s.keys()[3]).toEqual([]));
  s.editor.redo();
  await until(() => expect(s.keys()[3]).toEqual([52]));
  expect(s.held().name).toBe('Mine');
});

it('counts a drag as one undo', async () => {
  s.editor.replace([], 4, 'Mine');
  for (const length of [1, 2, 3]) s.editor.edit([n(0, 40, length)], [], 7);
  s.editor.undo();
  expect(s.editor.notes).toEqual([]);
});

it('puts unstored work back after the synth loads another sequence over it', async () => {
  s.editor.replace([n(0, 41)], 4, 'Mine');
  await until(() => expect(s.held().name).toBe('Mine'));
  await s.app.client!.getSequence(1);
  expect(s.held().name).not.toBe('Mine');
  s.app.setPatchParam(s.def('loadSequence'), 2);
  await until(() => expect(s.held().name).toBe('Mine'));
  expect(s.editor.notes).toEqual([n(0, 41)]);
});

it('keeps the edits when the slot is write protected', async () => {
  s.editor.replace([n(0, 41)], 4, 'Mine');
  s.kiwi.memoryProtected = true;
  expect(await s.editor.store('sequence', 3)).toBe(false);
  expect(s.app.error).toMatch(/protect/i);
  expect(s.editor.dirty).toBe(true);
  await until(() => expect(s.held().name).toBe('Mine'));
});

it('follows the playing step and changes a setting for one step only', async () => {
  s.app.setPatchParam(s.def('patchTempo'), 115);
  s.app.setPatchParam(s.def('seqClockDivide'), 2);
  const own = s.cutoff();
  s.editor.replace([n(0, 40), n(1, 43), n(2, 47), n(3, 50)], 4, 'Mine');
  s.editor.setStep('vcfCutoff', [2], 4000);
  await until(() => expect(s.held().name).toBe('Mine'));
  const seen = new Map<number, Set<number>>();
  const stop = s.app.client!.onTraffic((dir, b) => {
    if (dir === 'in' && (b[0] & 0xf0) === 0x90 && b[2]) seen.set(b[1], (seen.get(b[1]) ?? new Set()).add(s.cutoff()));
  });
  s.editor.play(true);
  const steps = new Set<number | null>();
  await until(() => {
    steps.add(s.editor.playStep);
    expect(seen.get(50)?.size).toBeTruthy();
    expect([...steps]).toEqual(expect.arrayContaining([0, 1, 2, 3]));
  });
  stop();
  expect([...seen.get(47)!].every((v) => Math.abs(v - 4000) < 40)).toBe(true);
  expect([seen.get(40), seen.get(43), seen.get(50)]).toEqual([new Set([own]), new Set([own]), new Set([own])]);
  s.editor.play(false);
  await until(() => expect(s.cutoff()).toBe(own));
  expect(s.editor.playStep).toBeNull();
});

it('changes settings step by step after a reconnect with the page closed', async () => {
  s.editor.replace([n(0, 40), n(1, 43)], 2, 'Mine');
  s.editor.setStep('vcfCutoff', [0], 4000);
  s.editor.setStep('vcfCutoff', [1], 1000);
  await until(() => expect(s.held().name).toBe('Mine'));
  await s.app.connectDemo();
  const kiwi = s.app.demoSynth!;
  await until(() => expect(decodeSequence(kiwi.sequenceEdit).name).toBe('Mine'));
  s.app.setPatchParam(s.def('patchTempo'), 115);
  s.app.setPatchParam(s.def('seqClockDivide'), 2);
  const { getParam } = await import('../protocol/patch');
  const heard: [number, number][] = [];
  s.app.client!.onTraffic((dir, b) => dir === 'in' && (b[0] & 0xf0) === 0x90 && b[2] && heard.push([b[1], getParam(kiwi.editBuffer, s.def('vcfCutoff'))]));
  s.editor.play(true);
  await until(() => expect(heard.length).toBeGreaterThan(5));
  for (const [note, cutoff] of heard.slice(2)) expect(Math.abs(cutoff - (note === 40 ? 4000 : 1000))).toBeLessThan(40);
});

it('leaves the memory of another synth alone until the page is opened', async () => {
  s.editor.replace([n(0, 40)], 2, 'Mine');
  await until(() => expect(s.held().name).toBe('Mine'));
  vi.spyOn(s.app, 'synthKey').mockReturnValue('another');
  await s.app.connectDemo();
  const kiwi = s.app.demoSynth!;
  const own = kiwi.sequenceEdit.slice();
  await new Promise((r) => setTimeout(r, 200));
  expect(kiwi.sequenceEdit).toEqual(own);
  await s.editor.connect();
  await until(() => expect(decodeSequence(kiwi.sequenceEdit).name).toBe('Mine'));
});

it('records keys step by step, with rests and ties', async () => {
  s.editor.replace([], 1, 'Mine');
  s.editor.record(true);
  const play = (...keys: number[]) => {
    for (const k of keys) s.editor.key(k, true);
    for (const k of keys) s.editor.key(k, false);
  };
  play(40, 47);
  s.editor.tie();
  s.editor.rest();
  play(43);
  expect(s.editor.notes).toEqual([n(0, 40, 2), n(0, 47, 2), n(3, 43)]);
  expect(s.editor.length).toBe(4);
  s.editor.record(false);
  play(50);
  expect(s.editor.notes).toHaveLength(3);
});

it('refuses a seventh note and says why', () => {
  const six = [40, 41, 42, 43, 44, 45].map((k) => n(0, k));
  s.editor.replace(six, 4, 'Mine');
  expect(s.editor.edit(s.place(six, [n(0, 60)]))).toBe(false);
  expect(s.editor.message).toMatch(/six notes/i);
  expect(s.editor.notes).toHaveLength(6);
});

it('sends pattern changes', async () => {
  s.editor.editPattern({ length: 7, name: 'Chop' });
  await until(() => expect(decodePattern(s.kiwi.patternEdit)).toMatchObject({ length: 7, name: 'Chop' }));
});

it('says what went wrong when a slot keeps something else with protect off', async () => {
  s.editor.editPattern({ name: 'Mine' });
  const { client } = s.app;
  const get = client!.requestDump.bind(client!);
  vi.spyOn(client!, 'requestDump').mockImplementation(async (...a) => (await get(...a)).map((b, i) => (i === 0 ? b ^ 1 : b)));
  expect(await s.editor.store('pattern', 2)).toBe(false);
  expect(s.app.error).toMatch(/something else/);
  expect(s.editor.patternDirty).toBe(true);
});

it('gives the first step its own setting from the first note on', async () => {
  s.app.setPatchParam(s.def('patchTempo'), 115);
  s.app.setPatchParam(s.def('seqClockDivide'), 2);
  s.editor.replace([n(0, 40), n(1, 43)], 2, 'Mine');
  s.editor.setStep('vcfCutoff', [0, 1], 4000);
  await until(() => expect(s.held().name).toBe('Mine'));
  const heard: number[] = [];
  s.app.client!.onTraffic((dir, b) => dir === 'in' && (b[0] & 0xf0) === 0x90 && b[2] && heard.push(s.cutoff()));
  s.editor.play(true);
  await until(() => expect(heard.length).toBeGreaterThan(3));
  // Another whole sound sent while playing keeps the step's value.
  s.app.setPatchParam(s.def('hold'), 1);
  await until(() => expect(heard.length).toBeGreaterThan(7));
  expect(heard.every((v) => Math.abs(v - 4000) < 40)).toBe(true);
});

it('puts the sound back when its step settings are undone, or the synth goes, while playing', async () => {
  const own = s.cutoff();
  s.app.setPatchParam(s.def('patchTempo'), 115);
  s.editor.replace([n(0, 40)], 1, 'Mine');
  s.editor.setStep('vcfCutoff', [0], 4000);
  s.editor.play(true);
  await until(() => expect(s.cutoff()).toBeGreaterThan(3900));
  s.editor.undo();
  await until(() => expect(s.cutoff()).toBe(own));
  s.editor.redo();
  await until(() => expect(s.cutoff()).toBeGreaterThan(3900));
  // Reading the sound back does not take the step's value for its own.
  await s.app.loadEditBuffer();
  expect([getCutoff(s), s.app.dirty]).toEqual([own, true]);
  await until(() => expect(s.cutoff()).toBeGreaterThan(3900));
  s.app.disconnect();
  expect(s.cutoff()).toBe(own);
});
const getCutoff = (t: typeof s) => (t.app.editBuffer[t.def('vcfCutoff').offset] << 7 | t.app.editBuffer[t.def('vcfCutoff').offset + 1]);

it('opens a slot cleanly while edits are still being sent', async () => {
  await s.editor.open('sequence', 0);
  const stored = s.keys();
  const { notes } = s.editor;
  s.editor.edit(notes.map((x) => ({ ...x, note: x.note + 1 })).slice(0, 4).concat(notes.slice(4)));
  await s.editor.open('sequence', 0);
  await new Promise((r) => setTimeout(r, 50));
  expect(s.keys()).toEqual(stored);
  expect([s.editor.notes, s.editor.dirty]).toEqual([notes, false]);
});

it('shows a sequence loaded from a file, and edits that one', async () => {
  const { encodeSequence, SEQUENCE_SIZE } = await import('../protocol/sequence');
  const { stepsFromNotes } = await import('./notes');
  await s.app.loadSequence(encodeSequence({ name: 'Imported', steps: stepsFromNotes([n(0, 70), n(1, 71)], 3), raw: new Uint8Array(SEQUENCE_SIZE) }));
  expect([s.editor.name, s.editor.notes.map((x) => x.note)]).toEqual(['Imported', [70, 71]]);
  s.editor.edit([...s.editor.notes, n(2, 72)]);
  await until(() => expect(s.keys()).toEqual([[70], [71], [72]]));
});

it('sends the whole sequence when it is edited while the synth is loading another', async () => {
  await s.editor.open('sequence', 0);
  const { name } = s.editor;
  await s.app.client!.getSequence(1);
  s.app.setPatchParam(s.def('loadSequence'), 2);
  s.editor.edit([n(0, 77), ...s.editor.notes.filter((x) => x.step > 0)]);
  await until(() => expect(s.held().name).toBe(name));
  expect(s.keys()[0]).toEqual([77]);
});

it('keeps the page as it is when the synth still holds the same sequence', async () => {
  await s.editor.open('sequence', 0);
  const { opened, slot } = s.editor;
  s.editor.setStep('vcfCutoff', [1], 100);
  const read = vi.spyOn(s.app.client!, 'getSequenceEditBuffer');
  s.app.setPatchParam(s.def('loadSequence'), 0);
  await until(() => expect(read).toHaveBeenCalled());
  await read.mock.results[0].value;
  await new Promise((r) => setTimeout(r, 20));
  expect([s.editor.opened, s.editor.slot, s.editor.canUndo]).toEqual([opened, slot, true]);
});

it('forgets its slot when another synth is connected', async () => {
  await s.editor.open('sequence', 1);
  s.editor.rename('Mine');
  await s.app.connectDemo();
  await s.editor.connect();
  expect([s.editor.slot, s.editor.name]).toEqual([null, 'Mine']);
  await until(() => expect(decodeSequence(s.app.demoSynth!.sequenceEdit).name).toBe('Mine'));
});

it('keeps the settings of a stored sequence through edits and undo', async () => {
  await s.editor.open('sequence', 0);
  s.editor.setStep('vcfCutoff', [1], 100);
  // Opened again before the settings were due to be saved.
  await s.editor.open('sequence', 0);
  expect(s.editor.settings.vcfCutoff?.[1]).toBe(100);
  s.editor.edit([]);
  await new Promise((r) => setTimeout(r, 450));
  s.editor.undo();
  await new Promise((r) => setTimeout(r, 450));
  s.editor.edit([]);
  await new Promise((r) => setTimeout(r, 450));
  await s.editor.open('sequence', 0);
  expect(s.editor.settings.vcfCutoff?.[1]).toBe(100);
});

it('undoes a pattern change and a drag too far', async () => {
  const { length } = s.editor.pattern;
  s.editor.replace([n(0, 40)], 4, 'Mine');
  s.editor.editPattern({ length: 7 });
  s.editor.undo();
  expect([s.editor.pattern.length, s.editor.name]).toEqual([length, 'Mine']);
  for (const l of [1, 90, 2]) s.editor.edit([n(0, 40, l)], [], 9);
  expect(s.editor.length).toBe(4);
});

it('empties the step a rest is recorded on', () => {
  s.editor.replace([n(0, 40, 3), n(1, 50)], 4, 'Mine');
  s.editor.cursor = 1;
  s.editor.record(true);
  s.editor.rest();
  expect([s.editor.notes, s.editor.cursor]).toEqual([[n(0, 40)], 2]);
  s.editor.key(20, true);
  s.editor.key(20, false);
  expect(s.editor.message).toMatch(/C2|G♯/);
});
