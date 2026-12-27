// Roland Juno-106 patch dumps, converted to Kiwi-106 patches.
//
//   F0 41 <30 patch | 31 manual> <channel 0-15> <patch 0-127> <16 sliders> <switches 1> <switches 2> F7

import { PATCH_COUNT, PATCH_PARAM_BY_ID, PATCH_SIZE, PATCHES_PER_GROUP, setParam, setPatchName } from './patch';
import type { ParsedSyx } from './syxfile';
import { SYSEX_END, SYSEX_START, splitSysex } from './sysex';

const ROLAND = 0x41;
const PATCH_DUMP = 0x30;
const MANUAL_DUMP = 0x31;
const DUMP_LENGTH = 24;

/** The sixteen slider bytes in dump order, and the Kiwi parameters each one sets. */
const SLIDERS: readonly (readonly string[])[] = [
  ['lfo1Rate'],
  ['lfo1Delay'],
  ['dcoLfoAmount'],
  ['pwmAmount'],
  ['noiseLevel'],
  ['vcfCutoff'],
  ['vcfResonance'],
  ['vcfEnvAmount'],
  ['vcfLfoAmount'],
  ['vcfKeyAmount'],
  ['vcaLevel'],
  // The Juno has one envelope. Both Kiwi envelopes get it, and everything listens to ENV 1.
  ['env1Attack', 'env2Attack'],
  ['env1Decay', 'env2Decay'],
  ['env1Sustain', 'env2Sustain'],
  ['env1Release', 'env2Release'],
  ['subLevel'],
];

/** 7-bit slider to 12-bit parameter, the scale of Kiwitechnics' own Juno-style factory patches. */
const SLIDER_SCALE = 32;

/** Each switch: the Kiwi parameter and its value, read from the two switch bytes. */
const SWITCHES: readonly (readonly [string, (sw1: number, sw2: number) => number])[] = [
  ['dcoRange', (sw1) => (sw1 & 0x01 ? 0 : sw1 & 0x02 ? 1 : 2)], // 16', 8', 4'
  ['dcoPulse', (sw1) => (sw1 >> 3) & 1],
  ['dcoSaw', (sw1) => (sw1 >> 4) & 1],
  ['chorus', (sw1) => (sw1 & 0x20 ? 0 : sw1 & 0x40 ? 1 : 2)], // bit 5 set: off; bit 6 set: I
  ['pwmSource', (_, sw2) => (sw2 & 0x01 ? 0 : 1)], // set: Manual; clear: LFO 1
  ['vcfEnvPolarity', (_, sw2) => (sw2 >> 1) & 1], // set: inverted
  ['vcaGate', (_, sw2) => (sw2 >> 2) & 1], // set: gate
  ['hpf', (_, sw2) => 3 - ((sw2 >> 3) & 3)], // stored upside down
];

/** What a Juno patch does not store and is not simply zero (off, none, Poly 1, ENV 1) on the Kiwi. */
const FIXED: readonly (readonly [string, number])[] = [
  ['lfo1Wave', 1], // triangle
  // The bender and its LFO push, set as in Kiwitechnics' factory patches.
  ['dcoBendAmount', 4095],
  ['dcoBendLfoAmount', 512],
  ['mwDcoLfo', 1],
];

function convert(dump: Uint8Array): Uint8Array {
  const patch = new Uint8Array(PATCH_SIZE);
  const number = dump[4];
  const label = `${number < 64 ? 'A' : 'B'}${((number >> 3) & 7) + 1}${(number & 7) + 1}`;
  setPatchName(patch, `Juno ${dump[2] === MANUAL_DUMP ? 'manual' : label}`);
  const set = (id: string, value: number) => setParam(patch, PATCH_PARAM_BY_ID.get(id)!, value);
  for (const [id, value] of FIXED) set(id, value);
  SLIDERS.forEach((ids, i) => ids.forEach((id) => set(id, dump[5 + i] * SLIDER_SCALE)));
  for (const [id, read] of SWITCHES) set(id, read(dump[21], dump[22]));
  return patch;
}

/** Throws unless the message starting at `start` is a whole, valid dump. */
function checkDump(bytes: Uint8Array, start: number, n: number): Uint8Array {
  const bad = (why: string) => new Error(`Juno-106 patch ${n}: ${why}. Nothing imported.`);
  let end = start + 1;
  while (end < bytes.length && bytes[end] < 0x80) end++;
  if (bytes[end] !== SYSEX_END) throw bad('cut short');
  const dump = bytes.subarray(start, end + 1);
  if (dump.length !== DUMP_LENGTH) throw bad(`${dump.length} bytes long, not ${DUMP_LENGTH}`);
  if (dump[3] > 0x0f) throw bad('MIDI channel out of range');
  if (![1, 2, 4].includes(dump[21] & 0x07)) throw bad('DCO range out of range');
  if (dump[22] > 0x1f) throw bad('switch byte out of range');
  return dump;
}

/**
 * The Juno-106 patches in a .syx file, or null if it holds none. One patch is for the edit buffer;
 * several fill the library in file order from the first slot of `group` (0-7).
 */
export function parseJunoSyx(bytes: Uint8Array, group: number): ParsedSyx | null {
  const dumps: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== SYSEX_START || bytes[i + 1] !== ROLAND) continue;
    if (bytes[i + 2] === PATCH_DUMP || bytes[i + 2] === MANUAL_DUMP) dumps.push(checkDump(bytes, i, dumps.length + 1));
  }
  if (!dumps.length) return null;
  const first = group * PATCHES_PER_GROUP;
  if (dumps.length > PATCH_COUNT - first) {
    throw new Error(`${dumps.length} Juno-106 patches do not fit from group ${group + 1}. Nothing imported.`);
  }
  return {
    patches: dumps.map((d, i) => ({ index: dumps.length === 1 ? null : first + i, data: convert(d) })),
    sequence: null,
    skipped: Math.max(0, splitSysex(bytes).length - dumps.length),
  };
}
