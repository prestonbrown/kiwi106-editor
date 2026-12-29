// Roland Juno-106 patch dumps, converted to Kiwi-106 patches.
//
//   F0 41 <30 patch | 31 manual> <channel 0-15> <patch 0-127> <16 sliders> <switches 1> <switches 2> F7

import { JUNO_TABLES } from './juno106Tables';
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
  // The Juno has one envelope. Its attack is a straight line and the Kiwi's a curve, so no single setting suits both
  // the filter and the volume. ENV 1 moves the filter, ENV 2 the volume, with a shorter attack.
  ['env1Attack', 'env2Attack'],
  ['env1Decay', 'env2Decay'],
  ['env1Sustain', 'env2Sustain'],
  ['env1Release', 'env2Release'],
  ['subLevel'],
];

/** 7-bit slider to 12-bit parameter, for the sliders that have the same scale on both synths. */
const SLIDER_SCALE = 32;

/** Tables for the other sliders, measured on a Kiwi-106 against recordings of a Juno-106. */
const TABLES: Readonly<Record<string, readonly number[]>> = {
  ...JUNO_TABLES,
  env1Attack: JUNO_TABLES.attack,
  env2Attack: JUNO_TABLES.attack,
  env2Release: JUNO_TABLES.env1Release,
};

const PWM_SLIDER = 3;
const CUTOFF_SLIDER = 5;
const ENV_SLIDER = 7;
const VCF_LFO_SLIDER = 8;
const KEY_SLIDER = 9;
const ATTACK_SLIDER = 11;
const DECAY_SLIDER = 12;
const SUSTAIN_SLIDER = 13;

/** Key follow turns around a lower note on the Juno. Taking this much cutoff off at full key follow makes up for it. */
const KEY_CUTOFF = 286;
const CUTOFF_OFFSET = 20;

/** The narrowest pulse at 16', 8' and 4'. A Juno's is never quite square, and the Kiwi's gets closer to square on high notes. */
const PULSE_MINIMUM = [120, 180, 240];

/** From here on the Juno's LFO sweeps the filter further than the Kiwi's slider can. The mod wheel adds the rest. */
const WIDE_SWEEP = JUNO_TABLES.vcfLfoAmount.indexOf(4095);

/** `y0` up to `x0`, `y1` from `x1` on, and a straight line between them. */
function ramp(x: number, x0: number, x1: number, y0: number, y1: number): number {
  return y0 + (y1 - y0) * Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
}

/** The envelopes' attack and decay, where one slider alone does not decide them. */
function envelopes(sliders: Uint8Array, inverted: boolean, gate: boolean): Record<string, number> {
  const attack = sliders[ATTACK_SLIDER];
  const decay = sliders[DECAY_SLIDER];
  const sustain = sliders[SUSTAIN_SLIDER];
  const time = JUNO_TABLES.attack[attack];
  // The Kiwi's attack is a curve: the wider it opens the filter, the later the high overtones come. Upside down it closes the filter,
  // and the moment it opens again has to come as late as on the Juno.
  let filter = attack > 7 ? ramp(sliders[ENV_SLIDER], 26, 29, 0.88, 0.75) : 0.88;
  if (inverted && attack > 7) filter = ramp(attack, 14, 58, 1.3, 1);
  // A volume that falls again at once needs a longer attack to reach its top as late as on the Juno.
  const volume = !gate && decay < 21 && sustain < 64 ? 1.43 : 0.6;
  // On the Juno an attack of 1 or 2 is over at once. On the Kiwi it would hold the high overtones back.
  const short = attack < 3;
  const set: Record<string, number> = { env1Attack: short ? 0 : filter * time, env2Attack: short ? 0 : volume * time };
  if (sustain === 127 && decay > 48) {
    set.env1Decay = set.env2Decay = 0; // at full sustain a long decay is not heard, but on the Kiwi it delays the release
  } else if (inverted && decay > 84) {
    set.env1Decay = set.env2Decay = ramp(decay, 84, 108, JUNO_TABLES.env1Decay[84], 4095);
  }
  return Object.fromEntries(Object.entries(set).map(([id, value]) => [id, Math.min(4095, Math.round(value))]));
}

function cutoff(slider: number, key: number): number {
  const value = slider * SLIDER_SCALE - (KEY_CUTOFF * key) / 127 + CUTOFF_OFFSET;
  return Math.round(Math.max(0, Math.min(4095, value)));
}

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

/** What a Juno patch does not store and is not simply zero (off, none, Poly 1) on the Kiwi. */
const FIXED: readonly (readonly [string, number])[] = [
  ['lfo1Wave', 1], // triangle
  ['vcaEnvSelect', 1], // ENV 2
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
  const sliders = dump.subarray(5, 5 + SLIDERS.length);
  SLIDERS.forEach((ids, i) => ids.forEach((id) => set(id, TABLES[id]?.[sliders[i]] ?? sliders[i] * SLIDER_SCALE)));
  set('vcfCutoff', cutoff(sliders[CUTOFF_SLIDER], sliders[KEY_SLIDER]));
  if (sliders[VCF_LFO_SLIDER] > WIDE_SWEEP) {
    set('mwVcf', 1);
    set('mwDcoLfo', 0); // the wheel would bring vibrato as well
  }
  const switches = Object.fromEntries(SWITCHES.map(([id, read]) => [id, read(dump[21], dump[22])]));
  for (const [id, value] of Object.entries(switches)) set(id, value);
  if (switches.dcoPulse) {
    set('pwmAmount', Math.max(PULSE_MINIMUM[switches.dcoRange], JUNO_TABLES.pwmAmount[sliders[PWM_SLIDER]]));
  }
  const shaped = envelopes(sliders, !!switches.vcfEnvPolarity, !!switches.vcaGate);
  for (const [id, value] of Object.entries(shaped)) set(id, value);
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
