import { describe, expect, it } from 'vitest';
import { buildBackup, parseBackup, STORED, STORED_KINDS, type StoredKind } from '../protocol/backup';
import { newPatch, PATCH_COUNT, PATCH_PARAM_BY_ID, setParam } from '../protocol/patch';
import { decodePattern, encodePattern, PATTERN_SIZE, SEQUENCE_SIZE, SLOT_COUNT } from '../protocol/sequence';
import { buildMessage, Cmd, parseMessage, splitSysex } from '../protocol/sysex';
import { readBackup, type RestoreHooks, writeBackup } from './backup';
import { KiwiClient } from './client';
import { SimTransport, VirtualKiwi } from './simulator';

/** A synth whose every slot and global differs from a fresh one's. */
function full(): VirtualKiwi {
  const kiwi = new VirtualKiwi();
  kiwi.patches = Array.from({ length: PATCH_COUNT }, (_, i) => {
    const p = newPatch(`Mine ${i}`);
    p[0x70] = i % 128;
    return p;
  });
  kiwi.patterns = kiwi.patterns.map((_, i) => encodePattern({ name: `Beat ${i}`, length: 2 + i, sections: Array.from({ length: 16 }, (_, s) => s % (i + 1) === 0) }));
  kiwi.sequences = kiwi.sequences.map((_, i) => {
    const s = new Uint8Array(SEQUENCE_SIZE).map((_, b) => (b + i) % 128);
    return s;
  });
  kiwi.globals[0x11] = 7;
  return kiwi;
}

const connect = (kiwi: VirtualKiwi) => new KiwiClient(new SimTransport(kiwi, 0), { timeoutMs: 20, writeGapMs: 0 });

/** `answer` rewrites the synth's replies to each message. */
function tamper(kiwi: VirtualKiwi, answer: (cmd: number | undefined, data: Uint8Array, replies: Uint8Array[]) => Uint8Array[]): void {
  const handle = kiwi.handle.bind(kiwi);
  kiwi.handle = (b) => {
    const replies = handle(b);
    const m = parseMessage(b);
    return answer(m?.cmd, m?.data ?? new Uint8Array(), replies);
  };
}

const hooks = (over: Partial<RestoreHooks> = {}): RestoreHooks => ({ canceled: () => false, progress: () => {}, wrote: () => {}, ...over });
const commands = (kiwi: VirtualKiwi) => kiwi.received.map((b) => parseMessage(b)?.cmd);
const memory = (kiwi: VirtualKiwi) => ({ patch: kiwi.patches, pattern: kiwi.patterns, sequence: kiwi.sequences });

async function backupOf(kiwi: VirtualKiwi) {
  const read = await readBackup(connect(kiwi), hooks());
  return parseBackup(buildBackup(read.backup!));
}

describe('full backup', () => {
  it('restores every slot exactly, through the file', async () => {
    const source = full();
    const backup = await backupOf(source);
    const target = new VirtualKiwi();
    const result = await writeBackup(connect(target), backup, STORED_KINDS, hooks());
    expect(memory(target)).toEqual(memory(source));
    expect(result).toEqual({ total: 528, verified: 528, differ: [], unchecked: [], stopped: null });
  });

  it('puts no globals block in the file', async () => {
    const read = await readBackup(connect(full()), hooks());
    const sent = splitSysex(buildBackup(read.backup!)).map((m) => parseMessage(m)!.cmd);
    expect(sent).toHaveLength(528);
    expect(sent).not.toContain(Cmd.GlobalDump);
  });

  it('never writes the globals block a file holds', async () => {
    const file = buildBackup((await readBackup(connect(full()), hooks())).backup!);
    const block = buildMessage(0, Cmd.GlobalDump, full().globals);
    const backup = parseBackup(Uint8Array.from([...block, ...file]));
    expect(backup.holdsGlobals).toBe(true);
    const target = new VirtualKiwi();
    const before = target.globals.slice();
    await writeBackup(connect(target), backup, STORED_KINDS, hooks());
    expect(commands(target)).not.toContain(Cmd.GlobalDump);
    expect(commands(target)).not.toContain(Cmd.GlobalParam);
    expect(target.globals).toEqual(before);
  });

  it('writes only the chosen kinds', async () => {
    const source = full();
    const backup = await backupOf(source);
    const target = new VirtualKiwi();
    const before = target.patches.map((p) => p.slice());
    await writeBackup(connect(target), backup, ['pattern'], hooks());
    expect(target.patterns).toEqual(source.patterns);
    expect(target.patches).toEqual(before);
    expect(commands(target)).not.toContain(Cmd.Sequence);
  });

  it.each(['dropped', 'short'])('asks again for a %s reply', async (fault) => {
    const kiwi = full();
    let spoiled = 0;
    tamper(kiwi, (cmd, data, replies) => {
      if (cmd !== Cmd.RequestPattern || data[0] !== 2 || spoiled === 2) return replies;
      spoiled++;
      return fault === 'dropped' ? [] : [Uint8Array.of(...replies[0].subarray(0, -3), 0xf7)];
    });
    const read = await readBackup(connect(kiwi), hooks());
    expect(spoiled).toBe(2);
    expect(read.backup!.pattern.get(2)).toEqual(kiwi.patterns[2]);
  });

  it('gives no backup, and names what never answered', async () => {
    const kiwi = full();
    tamper(kiwi, (cmd, data, replies) => (cmd === Cmd.RequestPatch && data[0] === 0 && data[1] === 9 ? [] : replies));
    const read = await readBackup(connect(kiwi), hooks());
    expect(read.backup).toBeNull();
    expect(read.failed).toEqual(['patch group 1, bank 2, patch 2']);
    // Each of the others twice, and this one three times.
    expect(commands(kiwi).filter((c) => c === Cmd.RequestPatch)).toHaveLength(2 * (PATCH_COUNT - 1) + 3);
  });

  /** One reply about patch 10 that is whole but holds a wrong value. */
  const misreadOnce = (kiwi: VirtualKiwi, nth: number) => {
    let asked = 0;
    tamper(kiwi, (cmd, data, replies) => {
      if (cmd !== Cmd.RequestPatch || data[0] !== 0 || data[1] !== 9 || ++asked !== nth) return replies;
      const wrong = replies[0].slice();
      wrong[10 + 0x4c] ^= 12;
      return [wrong];
    });
  };

  it.each([1, 2])('holds no wrong value when reply %d of a slot is wrong', async (nth) => {
    const kiwi = full();
    misreadOnce(kiwi, nth);
    const read = await readBackup(connect(kiwi), hooks());
    expect(read.backup!.patch.get(9)).toEqual(kiwi.patches[9]);
  });

  it('names a slot whose replies never agree', async () => {
    const kiwi = full();
    let n = 0;
    tamper(kiwi, (cmd, data, replies) => {
      if (cmd !== Cmd.RequestPatch || data[0] !== 0 || data[1] !== 9) return replies;
      const wrong = replies[0].slice();
      wrong[10 + 0x4c] = ++n;
      return [wrong];
    });
    expect(await readBackup(connect(kiwi), hooks())).toMatchObject({ backup: null, failed: ['patch group 1, bank 2, patch 2'] });
  });

  it('does not call a write failed over one wrong reply', async () => {
    const backup = await backupOf(full());
    const target = new VirtualKiwi();
    misreadOnce(target, 1);
    const result = await writeBackup(connect(target), backup, ['patch'], hooks());
    expect([result.verified, result.differ]).toEqual([PATCH_COUNT, []]);
  });

  it('stops asking a synth that has gone silent', async () => {
    const kiwi = full();
    tamper(kiwi, (cmd, data, replies) => (cmd === Cmd.RequestPatch && data[1] >= 4 ? [] : replies));
    const read = await readBackup(connect(kiwi), hooks());
    expect(read).toMatchObject({ backup: null, gaveUp: true });
    expect(read.failed).toHaveLength(3);
  });

  it('gives no backup when canceled, even at the last slot', async () => {
    let done = 0;
    const read = await readBackup(connect(full()), hooks({ canceled: () => done === 528, progress: (n) => (done = n) }));
    expect(done).toBe(528);
    expect(read.backup).toBeNull();
  });
});

describe('restore checks', () => {
  async function small() {
    const backup = await backupOf(full());
    for (const i of [...backup.patch.keys()]) if (i >= 8) backup.patch.delete(i);
    return backup;
  }

  it('stores the sequence a patch names, whichever is loaded', async () => {
    const backup = await small();
    for (const [i, slot] of [[1, 3], [2, 8], [4, 5]]) {
      setParam(backup.patch.get(i)!, PATCH_PARAM_BY_ID.get('seqEnable')!, 1);
      setParam(backup.patch.get(i)!, PATCH_PARAM_BY_ID.get('loadSequence')!, slot);
    }
    const target = new VirtualKiwi();
    const result = await writeBackup(connect(target), backup, ['patch'], hooks());
    expect(result).toMatchObject({ verified: 8, differ: [] });
    expect([1, 2, 4].map((i) => target.patches[i][0x57])).toEqual([3, 8, 5]);
  });

  it('names the slots that read back different', async () => {
    const backup = await small();
    const target = new VirtualKiwi();
    tamper(target, (cmd, data, replies) => {
      if (cmd === Cmd.Pattern && data[0] === 4) target.patterns[4] = new Uint8Array(PATTERN_SIZE);
      return replies;
    });
    const result = await writeBackup(connect(target), backup, STORED_KINDS, hooks());
    expect(result.differ).toEqual(['pattern 5']);
    expect(result.verified).toBe(result.total - 1);
  });

  it('names a slot whose read back never comes', async () => {
    const target = new VirtualKiwi();
    tamper(target, (cmd, data, replies) => (cmd === Cmd.RequestPattern && data[0] === 1 ? [] : replies));
    const result = await writeBackup(connect(target), await small(), STORED_KINDS, hooks());
    expect(result.unchecked).toEqual(['pattern 2']);
    expect(result.verified).toBe(result.total - 1);
  });

  it('stops at the first slot when memory protect is on', async () => {
    const backup = await small();
    const target = new VirtualKiwi();
    target.memoryProtected = true;
    target.globals[0x17] = 0;
    const result = await writeBackup(connect(target), backup, STORED_KINDS, hooks());
    expect(result.stopped).toBe('protected');
    expect(commands(target).filter((c) => c === Cmd.Patch)).toHaveLength(1);
  });

  it('stops between slots when canceled', async () => {
    const backup = await small();
    const target = new VirtualKiwi();
    let written = 0;
    const result = await writeBackup(connect(target), backup, STORED_KINDS, hooks({ wrote: () => written++, canceled: () => written === 3 }));
    expect(result).toMatchObject({ stopped: 'canceled', verified: 3 });
    expect(commands(target).filter((c) => c === Cmd.Patch)).toHaveLength(3);
  });
});

describe('backup file', () => {
  const one = (kind: StoredKind) => {
    const data = new Uint8Array(STORED[kind].size).fill(1);
    return buildBackup({ holdsGlobals: false, patch: new Map(), pattern: new Map(), sequence: new Map(), [kind]: new Map([[1, data]]) });
  };
  const join = (...files: Uint8Array[]) => Uint8Array.from(files.flatMap((f) => [...f]));

  it('holds names the readers can decode', async () => {
    const backup = await backupOf(full());
    expect(decodePattern(backup.pattern.get(3)!).name).toBe('Beat 3');
    expect(backup.patch.size).toBe(PATCH_COUNT);
    expect([backup.pattern.size, backup.sequence.size]).toEqual([SLOT_COUNT, SLOT_COUNT]);
  });

  it.each<[string, Uint8Array, string]>([
    ['empty', new Uint8Array(), 'empty'],
    ['another kind of file', new TextEncoder().encode('RIFF0000'), 'not a Kiwi-106 backup'],
    ["another maker's SysEx", Uint8Array.of(0xf0, 0x41, 0x30, 0x00, 0xf7), 'not a Kiwi-106 backup'],
    ['cut short', one('sequence').subarray(0, 900), 'cut short'],
    ['missing bytes inside a dump', join(one('patch').subarray(0, 100), one('patch').subarray(120)), 'cut short'],
    ['trailing junk', join(one('patch'), Uint8Array.of(0)), 'cut short'],
    ['a dump cut off by the next', join(one('patch').subarray(0, 60), one('pattern')), 'cut short'],
    ['a slot twice', join(one('pattern'), one('pattern')), 'pattern 2 twice'],
    ['an edit buffer', Uint8Array.of(0xf0, 0, 0x21, 0x16, 0x60, 3, 0, Cmd.PatchEditBuffer, 0, 0, 0xf7), 'not a Kiwi-106 backup'],
  ])('refuses a file that is %s', (_, bytes, message) => {
    expect(() => parseBackup(bytes)).toThrow(message);
  });
});
