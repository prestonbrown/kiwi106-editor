// Kiwi-106 firmware files: one SysEx message, `F0 00 21 16 60 03 <cmd> 00 00`, then the program as
// Intel HEX lines in ASCII, then F7. The file does not say which version it holds.

import { FIRMWARE_BOOT_CMD, FIRMWARE_PROGRAM_CMD, KIWI_106_FAMILY, KIWI_ID, KIWI_MANUFACTURER, SYSEX_END, SYSEX_START } from './sysex';

export type FirmwareKind = 'boot' | 'program';

export interface Firmware {
  kind: FirmwareKind;
  name: string;
  /** From the file's name, such as "2.07"; null when the name does not say. */
  version: string | null;
  /** The message to send. */
  bytes: Uint8Array;
}

const HEADER_LEN = 9;
const END_LINE = ':00000001FF';
/** Stands where the maker's number belongs in the files that come with the Vyzex program. */
const BLANKED = [0x7f, 0x7f, 0x7f];

const NOT_FIRMWARE = 'This is not a Kiwi-106 firmware file.';
const CUT_OFF = 'The file is cut off. Download it again.';
const damaged = (line: number): string => `The file is damaged (line ${line}). Download it again.`;

/** Checks a whole file, and throws what is wrong with it in words for the person who chose it. */
export function readFirmware(file: Uint8Array, name: string): Firmware {
  const bytes = file.slice();
  const maker = [bytes[1], bytes[2], bytes[3]];
  const is = (want: readonly number[]) => want.every((b, i) => maker[i] === b);
  const cmd = bytes[6];
  if (
    bytes.length <= HEADER_LEN ||
    bytes[0] !== SYSEX_START ||
    !(is(KIWI_MANUFACTURER) || is(BLANKED)) ||
    bytes[4] !== KIWI_ID ||
    bytes[5] !== KIWI_106_FAMILY ||
    (cmd !== FIRMWARE_BOOT_CMD && cmd !== FIRMWARE_PROGRAM_CMD) ||
    bytes[7] !== 0 ||
    bytes[8] !== 0
  ) {
    throw new Error(NOT_FIRMWARE);
  }
  bytes.set(KIWI_MANUFACTURER, 1);
  if (bytes[bytes.length - 1] !== SYSEX_END) throw new Error(CUT_OFF);

  let text = '';
  for (let i = HEADER_LEN; i < bytes.length - 1; i++) {
    if (bytes[i] > 0x7f) throw new Error('The file is damaged. Download it again.');
    text += String.fromCharCode(bytes[i]);
  }
  const lines = text.split(/\s+/).filter(Boolean);
  lines.forEach((line, i) => {
    if (!/^:([0-9A-Fa-f]{2}){5,}$/.test(line)) throw new Error(damaged(i + 1));
    const record = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    // Length, two of address, type, the data, and a checksum that brings the sum to 0.
    if (record.length !== record[0] + 5 || record.reduce((a, b) => a + b) % 256 !== 0) throw new Error(damaged(i + 1));
    if (line.toUpperCase() === END_LINE && i !== lines.length - 1) throw new Error(damaged(i + 1));
  });
  if (lines.length < 2 || lines[lines.length - 1].toUpperCase() !== END_LINE) throw new Error(CUT_OFF);

  const kind: FirmwareKind = cmd === FIRMWARE_BOOT_CMD ? 'boot' : 'program';
  return { kind, name, version: versionInName(name, kind), bytes };
}

/** Kiwitechnics name their files K106_Prog_v207_Build1.SYX and K106_Boot_v203_Build10.SYX. */
function versionInName(name: string, kind: FirmwareKind): string | null {
  const found = /^K106_(Prog|Boot)_v(\d)(\d\d)(_Build\d+)?\.syx$/i.exec(name);
  if (!found || (found[1].toLowerCase() === 'boot') !== (kind === 'boot')) return null;
  return `${found[2]}.${found[3]}`;
}
