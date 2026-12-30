import { describe, expect, it } from 'vitest';
import { bankFile } from '../../test/fixtures';
import { getPatchName, newPatch } from './patch';
import { getSequenceName } from './sequence';
import { buildMessage, Cmd } from './sysex';
import { buildEditBufferSyx, buildSyx, parseSyx } from './syxfile';
import { parseVyzex } from './vyzex';

describe('.syx patch files', () => {
  it('reproduce a full bank file byte for byte', () => {
    const original = bankFile();
    const parsed = parseSyx(original);
    expect(parsed.skipped).toBe(0);
    expect(parsed.patches.map((p) => p.index)).toEqual([...Array(512).keys()]);
    expect(getPatchName(parsed.patches[300].data)).toBe('Patch 301');
    expect([...buildSyx(parsed.patches as { index: number; data: Uint8Array }[])]).toEqual([...original]);
  });

  it('read a sequence sent from the edit buffer, with nothing lost', () => {
    // A $14 dump: one null byte, then a 20-byte name, the settings and 76 steps of 13 bytes.
    const sent = new Uint8Array(1659);
    sent.set([...'Test Run'.padEnd(20, ' ')].map((c) => c.charCodeAt(0)));
    sent[0x14] = 75;
    for (let i = 0x2f; i < 0x2f + 76 * 13; i++) sent[i] = (i * 7) % 128;
    const file = Uint8Array.of(0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x00, 0x14, 0x00, ...sent, 0xf7);
    const patch = buildEditBufferSyx(newPatch('Solo'));
    const parsed = parseSyx(Uint8Array.from([...patch, ...file]));
    expect(parsed.skipped).toBe(0);
    expect(parsed.patches).toHaveLength(1);
    expect(getSequenceName(parsed.sequence!)).toBe('Test Run');
    expect([...buildMessage(0, Cmd.SequenceEditBuffer, [0, ...parsed.sequence!])]).toEqual([...file]);
  });

  it('read an edit-buffer dump without an address and skip foreign messages', () => {
    const foreign = Uint8Array.of(0xf0, 0x41, 0x10, 0x00, 0xf7);
    const edit = buildEditBufferSyx(newPatch('Solo'));
    const parsed = parseSyx(Uint8Array.from([...foreign, ...edit]));
    expect(parsed.skipped).toBe(1);
    expect(parsed.patches).toHaveLength(1);
    expect(parsed.patches[0].index).toBeNull();
    expect(getPatchName(parsed.patches[0].data)).toBe('Solo');
  });
});

describe('a patch dump naming a slot the synth does not have', () => {
  it.each([
    [9, 5],
    [4, 0],
  ])('is skipped: bank %i, patch %i', (bank, patch) => {
    const parsed = parseSyx(buildMessage(0, Cmd.Patch, [bank, patch, ...newPatch('Far')]));
    expect([parsed.patches, parsed.skipped]).toEqual([[], 1]);
  });
});

describe('a Vyzex library', () => {
  it('gives its patches by their order, whatever slot the dumps name', () => {
    const names = ['First', 'Second'];
    const dumps = names.map((n) => buildMessage(0, Cmd.Patch, [2, 5, ...newPatch(n)]).fill(0x7f, 1, 4));
    const request = buildMessage(0, Cmd.RequestPatch, [0, 0]).fill(0x7f, 1, 4);
    const file = Uint8Array.from([...'LIST\0\0\0\0    FORM'].map((c) => c.charCodeAt(0)).concat([...request], ...dumps.map((d) => [...d])));
    const parsed = parseVyzex(file, 3)!;
    expect(parsed.patches.map((p) => [p.index, getPatchName(p.data)])).toEqual([[192, 'First'], [193, 'Second']]);
    expect(parseVyzex(dumps[0], 0)).toBeNull();
  });
});
