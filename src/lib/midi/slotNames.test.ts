import { describe, expect, it } from 'vitest';
import { newPatch, PATCH_PARAM_BY_ID, paramMessageData, setParam } from '../protocol/patch';
import { decodePattern, decodeSequence, NAME_LENGTH, PATTERN_SIZE, SEQUENCE_SIZE } from '../protocol/sequence';
import { Cmd, encodeAscii, parseMessage } from '../protocol/sysex';
import { KiwiClient } from './client';
import { SimTransport, VirtualKiwi } from './simulator';
import { readStoredNames, type SlotKind, SLOT_PARAM, slotText } from './slotNames';

describe('slot readout', () => {
  const stored = ['One', '', null, null, null, null, null, null];

  it('says there is none for slot 0', () => {
    expect(slotText('pattern', 0, stored)).toBe('-: No pattern');
    expect(slotText('sequence', 0, stored)).toBe('-: No sequence');
  });

  it('shows the stored name, and the number alone when it is blank or not read', () => {
    expect(slotText('pattern', 1, stored)).toBe('1: One');
    expect(slotText('pattern', 2, stored)).toBe('2');
    expect(slotText('pattern', 3, stored)).toBe('3');
  });
});

/** A synth holding unsaved work in both edit buffers. */
function setup(tamper?: (kiwi: VirtualKiwi) => void) {
  const kiwi = new VirtualKiwi();
  kiwi.patternEdit = kiwi.patterns[0].slice();
  encodeAscii(kiwi.patternEdit, 0, NAME_LENGTH, 'Unsaved');
  kiwi.sequenceEdit = kiwi.sequences[0].slice();
  kiwi.sequenceEdit[0x40] = 0x2a;
  const before = {
    pattern: kiwi.patternEdit.slice(),
    sequence: kiwi.sequenceEdit.slice(),
    patterns: kiwi.patterns.map((p) => p.slice()),
    sequences: kiwi.sequences.map((p) => p.slice()),
  };
  tamper?.(kiwi);
  const client = new KiwiClient(new SimTransport(kiwi, 0), { timeoutMs: 20, writeGapMs: 0 });
  const names: [SlotKind, number, string][] = [];
  const kept: boolean[] = [];
  const read = (canceled: () => boolean = () => false) =>
    readStoredNames(client, {
      canceled,
      connected: () => true,
      saved: () => kept.push(true),
      restored: () => kept.push(false),
      name: (...n) => names.push(n),
    });
  const restored = () => {
    expect(kiwi.patternEdit).toEqual(before.pattern);
    expect(kiwi.sequenceEdit).toEqual(before.sequence);
    expect(kiwi.patterns).toEqual(before.patterns);
    expect(kiwi.sequences).toEqual(before.sequences);
  };
  return { kiwi, client, names, kept, read, restored };
}

const commands = (kiwi: VirtualKiwi) => kiwi.received.map((b) => parseMessage(b)?.cmd);

describe('reading stored names', () => {
  it('reads all eight of each and leaves the synth as it was', async () => {
    const t = setup();
    await t.read();
    expect(t.names).toHaveLength(16);
    expect(t.names).toContainEqual(['pattern', 1, decodePattern(t.kiwi.patterns[0]).name]);
    expect(t.names).toContainEqual(['sequence', 3, decodeSequence(t.kiwi.sequences[2]).name]);
    expect(t.kept).toEqual([true, false]);
    t.restored();
  });

  it('puts the edit buffers back when canceled partway', async () => {
    const t = setup();
    await t.read(() => t.names.length >= 3);
    expect(t.names).toHaveLength(3);
    t.restored();
  });

  it('puts the edit buffers back when the synth stops answering one request', async () => {
    const t = setup((kiwi) => {
      const handle = kiwi.handle.bind(kiwi);
      kiwi.handle = (b) => {
        const replies = handle(b);
        const m = parseMessage(b);
        return m?.cmd === Cmd.RequestPattern && m.data[0] === 2 ? [] : replies;
      };
    });
    await expect(t.read()).rejects.toThrow('did not answer');
    expect(t.names).toHaveLength(4);
    t.restored();
  });

  it('loads no stored slot when the edit buffers cannot be saved', async () => {
    const t = setup((kiwi) => (kiwi.sequenceEdit = new Uint8Array(SEQUENCE_SIZE - 1)));
    await expect(t.read()).rejects.toThrow('sequence dump');
    expect(commands(t.kiwi)).not.toContain(Cmd.RequestPattern);
    expect(commands(t.kiwi)).not.toContain(Cmd.RequestSequence);
  });

  it('loads no stored slot when the pattern dump is short', async () => {
    const t = setup((kiwi) => (kiwi.patternEdit = new Uint8Array(PATTERN_SIZE - 1)));
    await expect(t.read()).rejects.toThrow('pattern dump');
    expect(commands(t.kiwi)).not.toContain(Cmd.RequestPattern);
  });

  it.each([
    ['pattern', Cmd.PatternEditBuffer],
    ['sequence', Cmd.SequenceEditBuffer],
  ])('keeps the copy when the synth does not take the %s back', async (_, write) => {
    const t = setup((kiwi) => {
      const handle = kiwi.handle.bind(kiwi);
      kiwi.handle = (b) => (parseMessage(b)?.cmd === write ? [] : handle(b));
    });
    await expect(t.read()).rejects.toThrow('not put back');
    expect(t.kept).toEqual([true]);
  });
});

describe('the simulated synth', () => {
  it('leaves both edit buffers alone on a slot change or a patch load', async () => {
    const t = setup();
    const patch = newPatch();
    for (const id of Object.values(SLOT_PARAM)) setParam(patch, PATCH_PARAM_BY_ID.get(id)!, 3);
    await t.client.sendEditBuffer(patch);
    const slot = PATCH_PARAM_BY_ID.get(SLOT_PARAM.sequence)!;
    setParam(patch, slot, 2);
    await t.client.setPatchParam(paramMessageData(patch, slot));
    await t.client.storePatch(0, patch);
    t.restored();
  });
});
