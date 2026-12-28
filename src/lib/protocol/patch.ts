// Kiwi-106 patch layout: 128 data bytes, as carried by commands $04 and $06 and addressed one
// parameter at a time by $0d/$0e. Offsets and bit positions follow manual v207, table 1.0.

import { decodeAscii, decodeNibbles, decodeU12, encodeAscii, encodeNibbles, encodeU12, U12_MAX } from './sysex';

export const PATCH_SIZE = 128;
export const PATCH_NAME_LENGTH = 20;
export const PATCHES_PER_BANK = 128;
export const BANK_COUNT = 4;
export const PATCH_COUNT = PATCHES_PER_BANK * BANK_COUNT;
/** The front panel shows 8 groups of 8 banks of 8 patches. */
export const PATCHES_PER_GROUP = 64;

export type ParamKind =
  /** 12-bit value in two bytes starting at `offset`. */
  | 'u12'
  /** `width` bits starting at bit `shift` of the byte at `offset`. */
  | 'field'
  /** 8-bit value split into two nibble bytes starting at `offset`. */
  | 'nibble8';

export interface ParamDef {
  id: string;
  label: string;
  section: string;
  kind: ParamKind;
  offset: number;
  shift?: number;
  width?: number;
  /** Names for each value of an enumerated field, in value order. */
  options?: readonly string[];
  /** Largest valid value when smaller than the encoding allows. */
  max?: number;
}

const SYNC = [
  'Free',
  '2 notes',
  'Dotted whole',
  'Whole',
  'Dotted 1/2',
  '1/2',
  'Dotted 1/4',
  '1/4',
  'Dotted 1/8',
  '1/4 triplet',
  '1/8',
  '1/8 triplet',
  '1/16',
  '1/16 triplet',
  '1/32',
  '1/32 triplet',
  '1/64 triplet',
] as const;

export const CLOCK_DIVIDE = [
  '1/2',
  '1/4',
  '1/8',
  '1/8 half swing',
  '1/8 full swing',
  '1/8 triplet',
  '1/16',
  '1/16 half swing',
  '1/16 full swing',
  '1/16 triplet',
  '1/32',
  '1/32 triplet',
  '1/64 triplet',
] as const;

const LFO_WAVES = ['Sine', 'Triangle', 'Square', 'Saw', 'Reverse saw', 'Random'] as const;
const ENV_SEL = ['ENV 1', 'ENV 2'] as const;
const LFO_SEL = ['LFO 1', 'LFO 2'] as const;
const POLARITY = ['Normal', 'Inverted'] as const;
const OFF_ON = ['Off', 'On'] as const;
const DYNAMICS = ['Off', '30%', '60%', '100%'] as const;
const SEQ_PATTERN_SLOT = ['None', '1', '2', '3', '4', '5', '6', '7', '8'] as const;

const u12 = (id: string, label: string, section: string, offset: number): ParamDef => ({ id, label, section, kind: 'u12', offset });
const field = (
  id: string,
  label: string,
  section: string,
  offset: number,
  shift: number,
  width: number,
  options?: readonly string[],
  max?: number,
): ParamDef => ({ id, label, section, kind: 'field', offset, shift, width, options, max });

export const PATCH_PARAMS: readonly ParamDef[] = [
  // DCO
  field('dcoRange', 'Range', 'DCO', 0x14, 0, 2, ["16'", "8'", "4'"]),
  field('dcoSaw', 'Saw', 'DCO', 0x14, 2, 1, OFF_ON),
  field('dcoPulse', 'Pulse', 'DCO', 0x14, 3, 1, OFF_ON),
  u12('dcoEnvAmount', 'ENV', 'DCO', 0x15),
  field('dcoEnvSelect', 'ENV source', 'DCO', 0x1f, 0, 1, ENV_SEL),
  field('dcoEnvPolarity', 'ENV polarity', 'DCO', 0x1f, 5, 1, POLARITY),
  u12('dcoLfoAmount', 'LFO', 'DCO', 0x17),
  field('dcoLfoSelect', 'LFO source', 'DCO', 0x1f, 1, 1, LFO_SEL),
  u12('dcoBendAmount', 'Bend', 'DCO', 0x19),
  u12('dcoBendLfoAmount', 'Mod wheel LFO', 'DCO', 0x1b),
  u12('pwmAmount', 'PWM', 'DCO', 0x1d),
  field('pwmSource', 'PWM source', 'DCO', 0x1f, 2, 3, ['Manual', 'LFO 1', 'LFO 2', 'ENV 1', 'ENV 2']),
  field('pwmEnvPolarity', 'PWM ENV polarity', 'DCO', 0x1f, 6, 1, POLARITY),
  u12('subLevel', 'Sub', 'DCO', 0x20),
  u12('noiseLevel', 'Noise', 'DCO', 0x22),

  // Filters
  field('hpf', 'HPF', 'VCF', 0x24, 0, 2, ['0', '1', '2', '3']),
  u12('vcfCutoff', 'Cutoff', 'VCF', 0x25),
  u12('vcfResonance', 'Resonance', 'VCF', 0x27),
  u12('vcfEnvAmount', 'ENV', 'VCF', 0x2b),
  field('vcfEnvSelect', 'ENV source', 'VCF', 0x31, 0, 1, ENV_SEL),
  field('vcfEnvPolarity', 'ENV polarity', 'VCF', 0x31, 2, 1, POLARITY),
  u12('vcfLfoAmount', 'LFO', 'VCF', 0x29),
  field('vcfLfoSelect', 'LFO source', 'VCF', 0x31, 1, 1, LFO_SEL),
  field('vcfLfoPolarity', 'LFO polarity', 'VCF', 0x31, 3, 1, POLARITY),
  u12('vcfKeyAmount', 'Key follow', 'VCF', 0x2d),
  u12('vcfBendAmount', 'Bend', 'VCF', 0x2f),

  // Amp
  u12('vcaLevel', 'Level', 'VCA', 0x4f),
  field('vcaGate', 'Mode', 'VCA', 0x53, 0, 1, ['ENV', 'Gate']),
  field('vcaEnvSelect', 'ENV source', 'VCA', 0x53, 1, 1, ENV_SEL),
  u12('vcaLfoAmount', 'LFO', 'VCA', 0x51),
  field('vcaLfoSelect', 'LFO source', 'VCA', 0x53, 2, 1, LFO_SEL),
  field('vcaLfoPolarity', 'LFO polarity', 'VCA', 0x53, 4, 1, POLARITY),

  // Envelopes
  u12('env1Attack', 'A', 'ENV 1', 0x32),
  u12('env1Decay', 'D', 'ENV 1', 0x34),
  u12('env1Sustain', 'S', 'ENV 1', 0x36),
  u12('env1Release', 'R', 'ENV 1', 0x38),
  u12('env2Attack', 'A', 'ENV 2', 0x3a),
  u12('env2Decay', 'D', 'ENV 2', 0x3c),
  u12('env2Sustain', 'S', 'ENV 2', 0x3e),
  u12('env2Release', 'R', 'ENV 2', 0x40),

  // LFOs
  field('lfo1Wave', 'Wave', 'LFO 1', 0x43, 0, 3, LFO_WAVES),
  u12('lfo1Rate', 'Rate', 'LFO 1', 0x44),
  u12('lfo1Delay', 'Delay', 'LFO 1', 0x46),
  field('lfo1Mode', 'Mode', 'LFO 1', 0x4d, 0, 1, ['Normal', 'Plus']),
  field('lfo1Sync', 'Sync', 'LFO 1', 0x4d, 1, 5, SYNC, SYNC.length - 1),
  field('lfo2Wave', 'Wave', 'LFO 2', 0x48, 0, 3, LFO_WAVES),
  u12('lfo2Rate', 'Rate', 'LFO 2', 0x49),
  u12('lfo2Delay', 'Delay', 'LFO 2', 0x4b),
  field('lfo2Mode', 'Mode', 'LFO 2', 0x67, 0, 1, ['Normal', 'Plus']),
  field('lfo2Sync', 'Sync', 'LFO 2', 0x67, 1, 5, SYNC, SYNC.length - 1),

  // Voice
  field('voiceMode', 'Voice mode', 'Voice', 0x59, 0, 3, ['Poly 1', 'Poly 2', 'Unison legato', 'Unison staccato', 'Mono legato', 'Mono staccato']),
  u12('detune', 'Detune', 'Voice', 0x5a),
  field('detuneScope', 'Detune applies to', 'Voice', 0x5c, 0, 1, ['Unison only', 'All but mono']),
  u12('portamentoRate', 'Portamento', 'Voice', 0x54),
  field('portamento', 'Portamento', 'Voice', 0x56, 0, 1, OFF_ON),
  field('chorus', 'Chorus', 'Voice', 0x4e, 0, 2, ['Off', 'I', 'II']),

  // Performance
  field('atDcoLfo', 'Aftertouch → DCO LFO', 'Control', 0x5e, 0, 1, OFF_ON),
  field('atVcf', 'Aftertouch → VCF', 'Control', 0x5e, 1, 1, OFF_ON),
  field('atVca', 'Aftertouch → VCA', 'Control', 0x5e, 2, 1, OFF_ON),
  field('mwDcoLfo', 'Mod wheel → DCO LFO', 'Control', 0x5f, 0, 1, OFF_ON),
  field('mwVcf', 'Mod wheel → VCF', 'Control', 0x5f, 1, 1, OFF_ON),
  field('mwVca', 'Mod wheel → VCA', 'Control', 0x5f, 2, 1, OFF_ON),
  field('dynamicsVcf', 'Velocity → VCF', 'Control', 0x66, 0, 2, DYNAMICS),
  field('dynamicsVca', 'Velocity → VCA', 'Control', 0x66, 2, 2, DYNAMICS),

  // Arpeggiator, sequencer, pattern
  field('arpEnable', 'Arpeggiator', 'Arp / Seq', 0x60, 0, 1, OFF_ON),
  field('seqEnable', 'Sequencer', 'Arp / Seq', 0x60, 1, 1, OFF_ON),
  field('patternEnable', 'Pattern', 'Arp / Seq', 0x60, 2, 1, OFF_ON),
  field('hold', 'Hold', 'Arp / Seq', 0x60, 3, 1, OFF_ON),
  field('arpOctaves', 'Arp range', 'Arp / Seq', 0x5d, 0, 2, ['1 oct', '2 oct', '3 oct']),
  field('arpMode', 'Arp mode', 'Arp / Seq', 0x5d, 3, 3, ['Up', 'Down', 'Up/down', 'Random', 'As played']),
  field('arpClockDivide', 'Arp rate', 'Arp / Seq', 0x63, 0, 4, CLOCK_DIVIDE, CLOCK_DIVIDE.length - 1),
  { id: 'patchTempo', label: 'Patch tempo', section: 'Arp / Seq', kind: 'nibble8', offset: 0x61 },
  field('loadSequence', 'Load sequence', 'Arp / Seq', 0x57, 0, 4, SEQ_PATTERN_SLOT, 8),
  field('loadPattern', 'Load pattern', 'Arp / Seq', 0x58, 0, 4, SEQ_PATTERN_SLOT, 8),
  field('seqClockDivide', 'Seq rate', 'Arp / Seq', 0x68, 0, 4, CLOCK_DIVIDE, CLOCK_DIVIDE.length - 1),
  field('seqKeyDownPlay', 'Seq plays only while a key is held', 'Arp / Seq', 0x64, 1, 1, OFF_ON),
  field('seqAutoTranspose', 'Seq transposes to last key', 'Arp / Seq', 0x64, 2, 1, OFF_ON),
  field('seqTransposeReset', 'Seq restarts on transpose', 'Arp / Seq', 0x64, 3, 1, OFF_ON),
  field('seqTranspose', 'Seq transpose', 'Arp / Seq', 0x65, 0, 6, undefined, 36),
];

export const PATCH_PARAM_BY_ID: ReadonlyMap<string, ParamDef> = new Map(PATCH_PARAMS.map((p) => [p.id, p]));

export function paramMax(def: ParamDef): number {
  if (def.max !== undefined) return def.max;
  switch (def.kind) {
    case 'u12':
      return U12_MAX;
    case 'nibble8':
      return 255;
    case 'field':
      return def.options ? def.options.length - 1 : (1 << def.width!) - 1;
  }
}

export function getParam(data: ArrayLike<number>, def: ParamDef): number {
  switch (def.kind) {
    case 'u12':
      return decodeU12(data[def.offset], data[def.offset + 1]);
    case 'nibble8':
      return decodeNibbles(data[def.offset], data[def.offset + 1]);
    case 'field':
      return (data[def.offset] >> def.shift!) & ((1 << def.width!) - 1);
  }
}

/** Writes the value into `data` (clamped to the parameter's range) and returns the byte offsets it changed. */
export function setParam(data: Uint8Array, def: ParamDef, value: number): number[] {
  const v = Math.max(0, Math.min(paramMax(def), Math.round(value)));
  const before = [data[def.offset], data[def.offset + 1]];
  switch (def.kind) {
    case 'u12':
      data.set(encodeU12(v), def.offset);
      break;
    case 'nibble8':
      data.set(encodeNibbles(v), def.offset);
      break;
    case 'field': {
      const mask = ((1 << def.width!) - 1) << def.shift!;
      data[def.offset] = (data[def.offset] & ~mask) | ((v << def.shift!) & mask);
      break;
    }
  }
  const changed: number[] = [];
  if (data[def.offset] !== before[0]) changed.push(def.offset);
  if (def.kind !== 'field' && data[def.offset + 1] !== before[1]) changed.push(def.offset + 1);
  return changed;
}

/**
 * The bytes of a "set patch parameter" ($0e) message for `def`: data offset, then a hi/lo pair.
 * 12-bit parameters send their two bytes; single-byte parameters send $00 and the whole byte,
 * so the sibling bits of a packed field go out unchanged. Nibble pairs send both nibbles at once.
 */
export function paramMessageData(data: ArrayLike<number>, def: ParamDef): [number, number, number] {
  switch (def.kind) {
    case 'u12':
      return [def.offset, data[def.offset] & 0x1f, data[def.offset + 1] & 0x7f];
    case 'field':
      return [def.offset, 0, data[def.offset] & 0x7f];
    case 'nibble8':
      return [def.offset, data[def.offset] & 0x0f, data[def.offset + 1] & 0x0f];
  }
}

export function getPatchName(data: ArrayLike<number>): string {
  return decodeAscii(data, 0, PATCH_NAME_LENGTH);
}

export function setPatchName(data: Uint8Array, name: string): void {
  encodeAscii(data, 0, PATCH_NAME_LENGTH, name);
}

/** Patch number as the front panel shows it: group 1-8, bank 1-8, patch 1-8. */
export function patchLocation(index: number): { group: number; bank: number; patch: number } {
  return {
    group: Math.floor(index / PATCHES_PER_GROUP) + 1,
    bank: Math.floor((index % PATCHES_PER_GROUP) / 8) + 1,
    patch: (index % 8) + 1,
  };
}

/** Bank and patch, the two digits on the synth's display: "35". */
export function patchDigits(index: number): string {
  const { bank, patch } = patchLocation(index);
  return `${bank}${patch}`;
}

/** Group, then the display's digits: "2-35". */
export const patchNumber = (index: number): string => `${patchLocation(index).group}-${patchDigits(index)}`;

export function patchWords(index: number): string {
  const { group, bank, patch } = patchLocation(index);
  return `group ${group}, bank ${bank}, patch ${patch}`;
}

/** Address bytes ($05/$06): bank 0-3 of 128 patches, then 0-127. */
export function patchAddress(index: number): [number, number] {
  return [Math.floor(index / PATCHES_PER_BANK), index % PATCHES_PER_BANK];
}

export function newPatch(name = 'Init'): Uint8Array {
  const p = new Uint8Array(PATCH_SIZE);
  setPatchName(p, name);
  const set = (id: string, v: number) => setParam(p, PATCH_PARAM_BY_ID.get(id)!, v);
  set('dcoRange', 1);
  set('dcoSaw', 1);
  set('vcfCutoff', U12_MAX);
  set('vcaLevel', 2048);
  set('env1Sustain', U12_MAX);
  set('env2Sustain', U12_MAX);
  return p;
}
