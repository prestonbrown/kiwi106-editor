// Kiwi-106 global settings: the 32-byte payload of command $01's reply, addressed singly by $0f/$10.

import { CLOCK_DIVIDE, getParam, type ParamDef } from './patch';

export const GLOBAL_SIZE = 32;

/** Firmware 2.07 leaves out the last byte, which is not used. */
export const isGlobalSize = (length: number): boolean => length === GLOBAL_SIZE || length === GLOBAL_SIZE - 1;

const OFF_ON = ['Off', 'On'] as const;
const CHANNELS = Array.from({ length: 16 }, (_, i) => String(i + 1));
const RX_TX = ['Off', 'Receive', 'Transmit', 'Receive + transmit'] as const;

export { CLOCK_DIVIDE };

export const GLOBAL_PARAMS: readonly ParamDef[] = [
  { id: 'midiChannelIn', label: 'MIDI channel in', section: 'MIDI', kind: 'field', offset: 0x00, shift: 0, width: 4, options: CHANNELS },
  { id: 'omni', label: 'Omni', section: 'MIDI', kind: 'field', offset: 0x00, shift: 4, width: 1, options: OFF_ON },
  { id: 'midiChannelOut', label: 'MIDI channel out', section: 'MIDI', kind: 'field', offset: 0x01, shift: 0, width: 4, options: CHANNELS },
  { id: 'seqChannelOut', label: 'Sequencer channel out', section: 'MIDI', kind: 'field', offset: 0x02, shift: 0, width: 4, options: CHANNELS },
  { id: 'deviceId', label: 'Device ID', section: 'MIDI', kind: 'field', offset: 0x03, shift: 0, width: 4, options: CHANNELS },
  { id: 'midiCc', label: 'MIDI CC', section: 'MIDI', kind: 'field', offset: 0x04, shift: 0, width: 2, options: RX_TX },
  { id: 'sysex', label: 'SysEx', section: 'MIDI', kind: 'field', offset: 0x05, shift: 0, width: 1, options: OFF_ON },
  { id: 'programChange', label: 'Program change', section: 'MIDI', kind: 'field', offset: 0x06, shift: 0, width: 2, options: RX_TX },
  { id: 'softThrough', label: 'Soft through', section: 'MIDI', kind: 'field', offset: 0x07, shift: 0, width: 2, options: ['Stop all', 'Pass all', 'Pass only non-CC', 'Stop only CCs in use'] },
  { id: 'clockOut', label: 'Send MIDI clock', section: 'Clock', kind: 'field', offset: 0x08, shift: 0, width: 1, options: OFF_ON },
  { id: 'clockSource', label: 'Clock source', section: 'Clock', kind: 'field', offset: 0x0a, shift: 0, width: 3, options: ['Internal', 'MIDI', 'Ext step', 'Ext 24 ppqn', 'Ext 48 ppqn'] },
  { id: 'clockRate', label: 'Internal tempo', section: 'Clock', kind: 'nibble8', offset: 0x11 },
  { id: 'internalVelocity', label: 'Internal velocity', section: 'Keyboard', kind: 'field', offset: 0x09, shift: 0, width: 7 },
  { id: 'mwLevel', label: 'Mod wheel level', section: 'Keyboard', kind: 'field', offset: 0x13, shift: 0, width: 7 },
  { id: 'atLevel', label: 'Aftertouch level', section: 'Keyboard', kind: 'field', offset: 0x14, shift: 0, width: 7 },
  { id: 'keyTransposeDisable', label: 'Key transpose', section: 'Keyboard', kind: 'field', offset: 0x15, shift: 0, width: 1, options: ['Enabled', 'Disabled'] },
  { id: 'pedalPolarity', label: 'Pedal polarity', section: 'Keyboard', kind: 'field', offset: 0x1a, shift: 0, width: 1, options: ['Normal (N/O)', 'Reversed (N/C)'] },
  { id: 'internalTune', label: 'Fine tune override', section: 'Keyboard', kind: 'field', offset: 0x19, shift: 0, width: 7 },
  { id: 'patternLevel', label: 'Pattern level', section: 'Pattern', kind: 'u12', offset: 0x0e },
  { id: 'patternVcf', label: 'Pattern → VCF cutoff', section: 'Pattern', kind: 'field', offset: 0x10, shift: 0, width: 1, options: OFF_ON },
  { id: 'patternVca', label: 'Pattern → VCA', section: 'Pattern', kind: 'field', offset: 0x10, shift: 1, width: 1, options: OFF_ON },
  { id: 'patternClock', label: 'Pattern clock', section: 'Pattern', kind: 'field', offset: 0x10, shift: 2, width: 1, options: ['Arp', 'Seq'] },
  { id: 'clockDisplay', label: 'Clock display', section: 'Display', kind: 'field', offset: 0x16, shift: 0, width: 1, options: OFF_ON },
  { id: 'scrollDisplay', label: 'Scrolling display', section: 'Display', kind: 'field', offset: 0x16, shift: 1, width: 1, options: OFF_ON },
  { id: 'memoryUnprotected', label: 'Memory protect switch', section: 'Display', kind: 'field', offset: 0x17, shift: 0, width: 1, options: ['Protected', 'Off'] },
];

/** Set only by the rear-panel switch; the editor shows it and never writes it. */
export const READ_ONLY_GLOBALS: ReadonlySet<string> = new Set(['memoryUnprotected']);

export const GLOBAL_PARAM_BY_ID: ReadonlyMap<string, ParamDef> = new Map(GLOBAL_PARAMS.map((p) => [p.id, p]));

const FINE_TEMPO_MAX = 215;

/** Tempo byte to BPM, as measured on the synth's own MIDI clock: steps of 1 BPM up to 220, then of 2 up to 300. */
export function clockByteToBpm(b: number): number {
  return b + 5 + Math.max(0, b - FINE_TEMPO_MAX);
}

/** The settings as "name: value" lines, for entering again by hand. */
export function globalsText(globals: Uint8Array): string {
  return GLOBAL_PARAMS.filter((p) => !READ_ONLY_GLOBALS.has(p.id))
    .map((p) => {
      const v = getParam(globals, p);
      const value = p.id === 'clockRate' ? `${clockByteToBpm(v)} BPM` : (p.options?.[v] ?? String(v));
      return `${p.section} · ${p.label}: ${value}\n`;
    })
    .join('');
}

/** The MIDI channel the synth listens on, 0-15. */
export const channelIn = (globals: ArrayLike<number>): number => getParam(globals, GLOBAL_PARAM_BY_ID.get('midiChannelIn')!);
