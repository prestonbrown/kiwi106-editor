import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBackup } from '../protocol/backup';
import { NAME_LENGTH } from '../protocol/sequence';
import { buildMessage, Cmd, encodeAscii } from '../protocol/sysex';
import { app } from '../state.svelte';
import { backupJob } from './backup.svelte';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }));

/** The demo synth with unsaved work in both edit buffers. */
async function setup() {
  await app.connectDemo();
  const kiwi = app.demoSynth!;
  kiwi.patternEdit = kiwi.patterns[0].slice();
  encodeAscii(kiwi.patternEdit, 0, NAME_LENGTH, 'Unsaved');
  kiwi.sequenceEdit = kiwi.sequences[0].slice();
  kiwi.sequenceEdit[0x40] = 0x2a;
  const before = { pattern: kiwi.patternEdit.slice(), sequence: kiwi.sequenceEdit.slice(), sound: kiwi.editBuffer.slice() };
  const untouched = async () => {
    await app.client!.idle();
    expect(kiwi.patternEdit).toEqual(before.pattern);
    expect(kiwi.sequenceEdit).toEqual(before.sequence);
    expect(kiwi.editBuffer).toEqual(before.sound);
    expect(app.savedBuffers).toBeNull();
    expect(app.loading).toBe(0);
  };
  return { kiwi, untouched };
}

const file = (bytes: Uint8Array) => new File([bytes as BlobPart], 'mine.syx');

afterEach(() => {
  app.disconnect();
  backupJob.close();
  backupJob.report = null;
});

describe('backup and restore in the editor', () => {
  it('saves one dated file and leaves what is being edited alone', async () => {
    const t = await setup();
    const save = vi.fn(async (_: Uint8Array, name: string) => name);
    await backupJob.backUp(save);
    expect(save).toHaveBeenCalledTimes(1);
    const [bytes, name] = save.mock.calls[0];
    expect(name).toMatch(/^kiwi-106-demo-backup-\d{4}-\d\d-\d\d\.syx$/);
    expect(parseBackup(bytes)).toMatchObject({ holdsGlobals: false });
    expect(parseBackup(bytes).patch.size).toBe(512);
    expect(backupJob.report?.text).toContain('Global settings are not included');
    const text = new TextDecoder().decode(backupJob.made!.settings!.bytes);
    expect(text).toContain('MIDI · SysEx: On\n');
    expect(text).toContain('Clock · Internal tempo: 120 BPM\n');
    expect(text).not.toContain('Memory protect');
    await t.untouched();
  });

  it('never calls a backup saved when the file was not written', async () => {
    await setup();
    await backupJob.backUp(() => Promise.reject('/downloads/x.syx: disk full'));
    expect(backupJob.report).toMatchObject({ text: 'Not saved. /downloads/x.syx: disk full', bad: true });
    expect(backupJob.made).not.toBeNull();
    await backupJob.save(backupJob.made!, async () => 'Saved: /downloads/x.syx');
    expect(backupJob.report).toMatchObject({ text: 'Saved: /downloads/x.syx', bad: false });
  });

  it('saves nothing when canceled, and puts the edit buffers back', async () => {
    const t = await setup();
    const save = vi.fn(async (_: Uint8Array, name: string) => name);
    const done = backupJob.backUp(save);
    await vi.waitFor(() => expect(backupJob.progress).toBeGreaterThan(0.1));
    backupJob.cancel();
    await done;
    expect(save).not.toHaveBeenCalled();
    expect(backupJob.report?.text).toContain('Canceled');
    await t.untouched();
  });

  it('restores a file, and shows the current patch as restored', async () => {
    const t = await setup();
    const save = vi.fn(async (_: Uint8Array, name: string) => name);
    await backupJob.backUp(save);
    const bytes: Uint8Array = save.mock.calls[0][0];
    await app.loadPatch(3);
    const saved = t.kiwi.patches[3].slice();
    const changed = saved.slice();
    changed[0] = 0x5a;
    await app.client!.storePatch(3, changed);
    await app.loadPatch(3);
    const sound = t.kiwi.patternEdit.slice();
    await backupJob.open(file(bytes));
    await backupJob.restore(['patch']);
    expect(t.kiwi.patches[3]).toEqual(saved);
    expect(app.editBuffer).toEqual(saved);
    expect(app.library.patches[3]).toEqual(saved);
    expect(t.kiwi.patternEdit).toEqual(sound);
    expect(backupJob.report).toMatchObject({ bad: false, text: '512 of 512 slots restored and checked' });
  });

  it('says it skipped the global settings a file holds', async () => {
    const t = await setup();
    const save = vi.fn(async (_: Uint8Array, name: string) => name);
    await backupJob.backUp(save);
    const block = buildMessage(0, Cmd.GlobalDump, t.kiwi.globals);
    await backupJob.open(file(Uint8Array.from([...block, ...save.mock.calls[0][0]])));
    await backupJob.restore(['pattern']);
    expect(backupJob.report?.text).toBe('8 of 8 slots restored and checked · global settings skipped');
  });

  it('says why a file cannot be opened', async () => {
    await backupJob.open(file(Uint8Array.of(1, 2, 3)));
    expect(backupJob.opened).toBeNull();
    expect(backupJob.report).toMatchObject({ bad: true, text: 'mine.syx: This is not a Kiwi-106 backup' });
  });
});
