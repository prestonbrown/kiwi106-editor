import { describe, expect, it } from 'vitest';
import { parseJunoSyx } from './juno106';
import { getParam, getPatchName, PATCH_PARAM_BY_ID, PATCH_PARAMS } from './patch';

// 8', pulse and saw off, chorus off.
const SW1 = 0x22;
// PWM by LFO, VCF envelope normal, VCA envelope, HPF 0.
const SW2 = 0x18;

interface Dump {
  type?: number;
  channel?: number;
  number?: number;
  sliders?: number[];
  sw1?: number;
  sw2?: number;
}

function dump({ type = 0x30, channel = 0, number = 0, sliders = Array(16).fill(0), sw1 = SW1, sw2 = SW2 }: Dump = {}): number[] {
  return [0xf0, 0x41, type, channel, number, ...sliders, sw1, sw2, 0xf7];
}

const parse = (bytes: number[], group = 0) => parseJunoSyx(Uint8Array.from(bytes), group)!;
const value = (data: Uint8Array, id: string) => getParam(data, PATCH_PARAM_BY_ID.get(id)!);
const one = (d: Dump = {}) => parse(dump(d)).patches[0].data;

// Slider order of the dump.
const SLIDERS = [
  ['lfo1Rate'],
  ['lfo1Delay'],
  ['dcoLfoAmount'],
  ['pwmAmount'],
  ['noiseLevel'],
  ['vcfCutoff'],
  ['vcfResonance'],
  ['vcfEnvAmount'],
  ['vcfLfoAmount'],
  ['vcfKeyAmount', 'vcfCutoff'], // key follow also moves the cutoff
  ['vcaLevel'],
  ['env1Attack', 'env2Attack'],
  ['env1Decay', 'env2Decay'],
  ['env1Sustain', 'env2Sustain'],
  ['env1Release', 'env2Release'],
  ['subLevel'],
];

describe('Juno-106 sliders', () => {
  it('each move their own settings and no others', () => {
    const before = one({ sliders: Array(16).fill(30) });
    SLIDERS.forEach((ids, i) => {
      const sliders = Array(16).fill(30);
      sliders[i] = 32;
      const after = one({ sliders });
      const moved = PATCH_PARAMS.filter((p) => getParam(after, p) !== getParam(before, p)).map((p) => p.id);
      expect(moved.sort()).toEqual([...ids].sort());
    });
  });

  it('give a filter sweep wider than the LFO slider to the mod wheel', () => {
    const wheel = (vcfLfo: number) => {
      const data = one({ sliders: Array(16).fill(0).with(8, vcfLfo) });
      return [value(data, 'mwVcf'), value(data, 'mwDcoLfo')];
    };
    expect(wheel(32)).toEqual([0, 1]);
    expect(wheel(38)).toEqual([1, 0]);
  });

  it('stay in range at both ends', () => {
    const low = one();
    const high = one({ sliders: Array(16).fill(127).with(13, 126) }); // full sustain leaves no use for the decay
    for (const id of SLIDERS.flat()) {
      expect(value(low, id)).toBeLessThan(value(high, id));
      expect(value(high, id)).toBeLessThanOrEqual(4095);
    }
    // The filter has to whistle by itself here: some factory patches have no other sound.
    expect(value(high, 'vcfResonance')).toBeGreaterThanOrEqual(3900);
  });
});

describe('Juno-106 switches', () => {
  it.each([
    ['dcoRange', { sw1: 0x21 }, 0],
    ['dcoRange', { sw1: 0x22 }, 1],
    ['dcoRange', { sw1: 0x24 }, 2],
    ['dcoPulse', { sw1: SW1 }, 0],
    ['dcoPulse', { sw1: SW1 | 0x08 }, 1],
    ['dcoSaw', { sw1: SW1 }, 0],
    ['dcoSaw', { sw1: SW1 | 0x10 }, 1],
    ['chorus', { sw1: 0x22 }, 0],
    ['chorus', { sw1: 0x62 }, 0],
    ['chorus', { sw1: 0x42 }, 1],
    ['chorus', { sw1: 0x02 }, 2],
    ['pwmSource', { sw2: SW2 }, 1],
    ['pwmSource', { sw2: SW2 | 0x01 }, 0],
    ['vcfEnvPolarity', { sw2: SW2 }, 0],
    ['vcfEnvPolarity', { sw2: SW2 | 0x02 }, 1],
    ['vcaGate', { sw2: SW2 }, 0],
    ['vcaGate', { sw2: SW2 | 0x04 }, 1],
    ['hpf', { sw2: 0x18 }, 0],
    ['hpf', { sw2: 0x10 }, 1],
    ['hpf', { sw2: 0x08 }, 2],
    ['hpf', { sw2: 0x00 }, 3],
  ] as const)('%s from %o is %i', (id, bytes, expected) => {
    expect(value(one(bytes), id)).toBe(expected);
  });
});

describe('what a Juno patch does not store', () => {
  it('is neutral', () => {
    const set = new Map<string, number>([
      ['dcoRange', 1],
      ['pwmSource', 1],
      ['lfo1Wave', 1],
      ['dcoBendAmount', 4095],
      ['dcoBendLfoAmount', 512],
      ['mwDcoLfo', 1],
      ['vcaEnvSelect', 1], // the volume has an envelope of its own
      ['lfo1Rate', 72], // the slowest LFO of the Juno
      ['vcfCutoff', 20],
      ['env1Decay', 3],
      ['env1Release', 3],
      ['env2Decay', 3],
      ['env2Release', 3],
    ]);
    const data = one();
    for (const p of PATCH_PARAMS) expect([p.id, getParam(data, p)]).toEqual([p.id, set.get(p.id) ?? 0]);
  });

  it('names patches by their Juno number', () => {
    expect(getPatchName(one({ number: 0 }))).toBe('Juno A11');
    expect(getPatchName(one({ number: 63 }))).toBe('Juno A88');
    expect(getPatchName(one({ number: 74 }))).toBe('Juno B23');
    expect(getPatchName(one({ type: 0x31, number: 74 }))).toBe('Juno manual');
  });
});

describe('Juno-106 files', () => {
  const two = [...dump({ number: 0 }), ...dump({ number: 1, sw1: 0x21 })];

  it('sends a single patch to the edit buffer', () => {
    expect(parse(dump(), 3).patches.map((p) => p.index)).toEqual([null]);
    expect(parse(dump({ type: 0x31 })).patches.map((p) => p.index)).toEqual([null]);
  });

  it('fills the library from the group on view', () => {
    const { patches, skipped } = parse(two, 2);
    expect(patches.map((p) => p.index)).toEqual([128, 129]);
    expect(patches.map((p) => value(p.data, 'dcoRange'))).toEqual([1, 0]);
    expect(skipped).toBe(0);
  });

  it('ignores other messages and loose bytes', () => {
    const parameter = [0xf0, 0x41, 0x32, 0x00, 0x05, 0x40, 0xf7];
    const other = [0xf0, 0x7e, 0x00, 0x06, 0x01, 0xf7];
    const bytes = [0x12, 0xf7, ...other, ...dump(), 0xb0, 0x01, 0x7f, ...parameter, ...dump({ number: 1 }), 0x33];
    const { patches, skipped } = parse(bytes);
    expect(patches.map((p) => getPatchName(p.data))).toEqual(['Juno A11', 'Juno A12']);
    expect(skipped).toBe(2);
  });

  it('is not claimed without a patch dump', () => {
    expect(parseJunoSyx(Uint8Array.from([0xf0, 0x41, 0x32, 0x00, 0x05, 0x40, 0xf7]), 0)).toBeNull();
    expect(parseJunoSyx(new Uint8Array(), 0)).toBeNull();
  });

  it.each([
    ['ends early', [...dump(), ...dump().slice(0, 12)], /patch 2: cut short/],
    ['runs into the next message', [...dump().slice(0, -1), ...dump()], /patch 1: cut short/],
    ['stops after the type', [0xf0, 0x41, 0x30], /cut short/],
    ['is short a byte', [...dump().slice(0, 10), ...dump().slice(11)], /23 bytes long/],
    ['has an extra byte', [...dump().slice(0, 10), 0, ...dump().slice(10)], /25 bytes long/],
    ['names channel 17', dump({ channel: 16 }), /channel/],
    ['has no range', dump({ sw1: 0x20 }), /range/],
    ['has two ranges', dump({ sw1: 0x23 }), /range/],
    ['sets an unused switch bit', dump({ sw2: 0x20 }), /switch byte/],
    ['has a data byte over 127', dump({ sliders: [0x80, ...Array(15).fill(0)] }), /cut short/],
  ] as const)('refuses a dump that %s', (_, bytes, message) => {
    expect(() => parse([...bytes])).toThrow(message);
  });

  it('refuses a bank that runs past the last slot', () => {
    const bank = Array.from({ length: 65 }, () => dump()).flat();
    expect(() => parse(bank, 7)).toThrow(/do not fit/);
    expect(parse(bank, 6).patches).toHaveLength(65);
  });
});
