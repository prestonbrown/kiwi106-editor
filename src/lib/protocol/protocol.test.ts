import { describe, expect, it } from 'vitest';
import { bankFile } from '../../test/fixtures';
import { GLOBAL_PARAMS, GLOBAL_SIZE } from './global';
import { getParam, PATCH_PARAM_BY_ID, PATCH_PARAMS, PATCH_SIZE, paramMax, paramMessageData, type ParamDef, patchDigits, patchLocation, patchNumber, patchWords, setParam } from './patch';
import { decodePattern, decodeSequence, encodePattern, encodeSequence, PATTERN_SIZE, SEQUENCE_SIZE, type SeqStep } from './sequence';
import { buildMessage, Cmd, decodeAscii, decodeU12, encodeAscii, encodeU12, parseInquiryReply, parseMessage, splitSysex } from './sysex';

const bank = splitSysex(bankFile());

describe('SysEx framing', () => {
  it('builds the documented header', () => {
    expect([...buildMessage(3, Cmd.RequestGlobalDump)]).toEqual([0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x03, 0x01, 0xf7]);
  });

  it('refuses data bytes with the high bit set', () => {
    expect(() => buildMessage(0, Cmd.PatchParam, [0x80])).toThrow(RangeError);
  });

  it('ignores other manufacturers and truncated messages', () => {
    expect(parseMessage([0xf0, 0x41, 0x10, 0x16, 0x60, 0x03, 0x00, 0x01, 0xf7])).toBeNull();
    expect(parseMessage([0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x00, 0x01])).toBeNull();
  });

  it('decodes 12-bit pairs as hi<<7 | lo', () => {
    expect(decodeU12(0x1f, 0x7f)).toBe(4095);
    expect(decodeU12(0x01, 0x00)).toBe(128);
    expect(decodeU12(0x00, 0x01)).toBe(1);
    expect(encodeU12(2049)).toEqual([0x10, 0x01]);
    expect(encodeU12(9999)).toEqual([0x1f, 0x7f]);
  });

  it('reads a device inquiry reply', () => {
    const r = parseInquiryReply([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x00, 0x21, 0x16, 0x60, 0x03, 0x00, 2, 7, 2, 3, 1, 4, 0xf7]);
    expect(r).toEqual({ channel: 0, programVersion: '2.07', bootloaderVersion: '2.03', build: 1, deviceId: 4 });
    expect(parseInquiryReply([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x41, 0x10, 0x16, 0x60, 0x03, 0x00, 2, 7, 2, 3, 1, 4, 0xf7])).toBeNull();
  });
});

describe('a full bank of patch dumps', () => {
  it('splits into 512 messages that re-encode byte for byte', () => {
    expect(bank).toHaveLength(512);
    for (const raw of bank) {
      const m = parseMessage(raw)!;
      expect(m.cmd).toBe(Cmd.Patch);
      expect(m.data).toHaveLength(2 + PATCH_SIZE);
      expect([...buildMessage(m.deviceId, m.cmd, m.data)]).toEqual([...raw]);
    }
  });
});

function claimedBits(defs: readonly ParamDef[]): Map<string, string> {
  const owner = new Map<string, string>();
  for (const d of defs) {
    const bits: [number, number][] = [];
    if (d.kind === 'field') for (let b = 0; b < d.width!; b++) bits.push([d.offset, d.shift! + b]);
    else for (let b = 0; b < 7; b++) bits.push([d.offset, b], [d.offset + 1, b]);
    for (const [o, b] of bits) {
      const key = `${o}:${b}`;
      if (owner.has(key)) throw new Error(`${d.id} overlaps ${owner.get(key)} at byte ${o} bit ${b}`);
      owner.set(key, d.id);
    }
  }
  return owner;
}

describe.each([
  ['patch', PATCH_PARAMS, PATCH_SIZE],
  ['global', GLOBAL_PARAMS, GLOBAL_SIZE],
] as const)('%s parameter table', (_name, defs, size) => {
  it('gives every bit to at most one parameter', () => {
    expect(() => claimedBits(defs)).not.toThrow();
  });

  it('writes each parameter without disturbing the others', () => {
    for (const def of defs) {
      const buf = new Uint8Array(size);
      for (const other of defs) if (other !== def) setParam(buf, other, paramMax(other));
      const snapshot = defs.filter((o) => o !== def).map((o) => getParam(buf, o));
      for (const v of [paramMax(def), 0, Math.floor(paramMax(def) / 2)]) {
        setParam(buf, def, v);
        expect(getParam(buf, def), def.id).toBe(v);
        expect(defs.filter((o) => o !== def).map((o) => getParam(buf, o)), def.id).toEqual(snapshot);
      }
    }
  });

  it('keeps every byte 7-bit at the extremes', () => {
    const buf = new Uint8Array(size);
    for (const def of defs) setParam(buf, def, paramMax(def));
    expect(Math.max(...buf)).toBeLessThanOrEqual(0x7f);
  });
});

describe('single-parameter messages', () => {
  it('send a 12-bit pair at the hi-byte offset', () => {
    const p = new Uint8Array(PATCH_SIZE);
    const cutoff = PATCH_PARAM_BY_ID.get('vcfCutoff')!;
    setParam(p, cutoff, 3000);
    expect(paramMessageData(p, cutoff)).toEqual([0x25, ...encodeU12(3000)]);
  });

  it('send the whole byte for a packed field so its neighbors survive', () => {
    const p = new Uint8Array(PATCH_SIZE);
    setParam(p, PATCH_PARAM_BY_ID.get('dcoSaw')!, 1);
    setParam(p, PATCH_PARAM_BY_ID.get('dcoRange')!, 2);
    expect(paramMessageData(p, PATCH_PARAM_BY_ID.get('dcoPulse')!)).toEqual([0x14, 0, 0b0110]);
    setParam(p, PATCH_PARAM_BY_ID.get('patchTempo')!, 200);
    expect(paramMessageData(p, PATCH_PARAM_BY_ID.get('patchTempo')!)).toEqual([0x61, 12, 8]);
  });

  it('clamps out-of-range values', () => {
    const p = new Uint8Array(PATCH_SIZE);
    const mode = PATCH_PARAM_BY_ID.get('voiceMode')!;
    setParam(p, mode, 7);
    expect(getParam(p, mode)).toBe(5);
  });
});

describe('patch numbering', () => {
  it('maps memory index to the front panel group/bank/patch', () => {
    expect(patchLocation(0)).toEqual({ group: 1, bank: 1, patch: 1 });
    expect(patchLocation(9)).toEqual({ group: 1, bank: 2, patch: 2 });
    expect(patchLocation(511)).toEqual({ group: 8, bank: 8, patch: 8 });
  });
});

describe('patterns', () => {
  it('put section 1 in bit 0 of byte $17 and section 16 in bit 3 of $14', () => {
    const sections = Array(16).fill(false);
    sections[0] = true;
    sections[15] = true;
    const data = encodePattern({ name: 'P', sections, length: 16 });
    expect(data).toHaveLength(PATTERN_SIZE);
    expect(data[0x17]).toBe(0b0001);
    expect(data[0x14]).toBe(0b1000);
    expect(data[0x1c]).toBe(15);
    expect(decodePattern(data)).toEqual({ name: 'P', sections, length: 16 });
  });
});

describe('sequences', () => {
  const step = (n: number): SeqStep => ({ notes: [n, n + 4, 0, 0, 0, 0], ties: [true, false, false, false, false, true], levels: [100, 90, 0, 0, 0, 0] });

  it('round-trip steps, names and untouched reserved bytes', () => {
    const raw = new Uint8Array(SEQUENCE_SIZE);
    raw[0x20] = 0x55; // reserved area
    const seq = { name: 'Arp line', steps: [step(60), step(62)], raw };
    const bytes = encodeSequence(seq);
    expect(bytes[0x14]).toBe(1);
    expect(bytes[0x20]).toBe(0x55);
    // voice 1 tie is the high bit of byte 7: 00abcdef
    expect(bytes[0x2f + 6]).toBe(0b100001);
    const back = decodeSequence(bytes);
    expect(back.name).toBe('Arp line');
    expect(back.steps).toEqual(seq.steps);
  });

  it('store the length counted from zero', () => {
    const data = new Uint8Array(SEQUENCE_SIZE);
    data[0x14] = 75;
    expect(decodeSequence(data).steps).toHaveLength(76);
    const full = encodeSequence({ name: '', steps: Array.from({ length: 124 }, () => step(50)), raw: data });
    expect(full).toHaveLength(1659);
    expect(full[0x14]).toBe(123);
    expect(decodeSequence(full).steps).toHaveLength(124);
  });

  it('write an empty sequence as one silent step', () => {
    const bytes = encodeSequence({ name: '', steps: [], raw: new Uint8Array(0) });
    expect(bytes[0x14]).toBe(0);
    expect(decodeSequence(bytes).steps).toEqual([{ notes: [0, 0, 0, 0, 0, 0], ties: Array(6).fill(true), levels: [0, 0, 0, 0, 0, 0] }]);
  });

  it('decode only whole steps from a short edit-buffer payload', () => {
    const full = encodeSequence({ name: '', steps: Array.from({ length: 100 }, () => step(50)), raw: new Uint8Array(SEQUENCE_SIZE) });
    const short = full.slice(0, 892);
    expect(decodeSequence(short).steps).toHaveLength(Math.floor((892 - 0x2f) / 13));
  });
});

describe('names', () => {
  it('lose their accents, and keep a question mark for each character left over', () => {
    const out = new Uint8Array(12);
    encodeAscii(out, 0, 12, 'Ångström 🎹ø');
    expect(decodeAscii(out, 0, 12)).toBe('Angstrom ??');
  });
});

describe('patch numbers as text', () => {
  it('writes group, then bank and patch as the synth displays them', () => {
    expect([patchNumber(0), patchNumber(64 + 8 * 2 + 4), patchDigits(64 + 8 * 2 + 4)]).toEqual(['1-11', '2-35', '35']);
    expect(patchWords(511)).toBe('group 8, bank 8, patch 8');
  });
});
