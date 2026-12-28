// Kiwi-106 SysEx framing, from the Kiwi-106 Upgrade User Manual v207, "Midi Sysex Data".
//
//   F0 00 21 16 60 03 <device id 0-15> <command> <data...> F7

export const SYSEX_START = 0xf0;
export const SYSEX_END = 0xf7;
export const KIWI_MANUFACTURER = [0x00, 0x21, 0x16] as const;
export const KIWI_ID = 0x60;
export const KIWI_106_FAMILY = 0x03;

export const Cmd = {
  RequestGlobalDump: 0x01,
  GlobalDump: 0x02,
  RequestPatchEditBuffer: 0x03,
  PatchEditBuffer: 0x04,
  RequestPatch: 0x05,
  Patch: 0x06,
  RequestPattern: 0x07,
  Pattern: 0x08,
  RequestSequence: 0x09,
  Sequence: 0x0a,
  RequestPatchName: 0x0b,
  PatchName: 0x0c,
  RequestPatchParam: 0x0d,
  PatchParam: 0x0e,
  RequestGlobalParam: 0x0f,
  GlobalParam: 0x10,
  RequestPatternEditBuffer: 0x11,
  PatternEditBuffer: 0x12,
  RequestSequenceEditBuffer: 0x13,
  SequenceEditBuffer: 0x14,
  RequestSequenceStep: 0x15,
  SequenceStep: 0x16,
} as const;
export type Cmd = (typeof Cmd)[keyof typeof Cmd];

/** Commands that are firmware loads rather than editor traffic (bootloader mode only). */
export const FIRMWARE_PROGRAM_CMD = 0x61;
export const FIRMWARE_BOOT_CMD = 0x60;

export interface KiwiMessage {
  deviceId: number;
  cmd: number;
  data: Uint8Array;
}

const HEADER_LEN = 7; // F0 + 3 manufacturer + Kiwi ID + family + device id

export function buildMessage(deviceId: number, cmd: number, data: ArrayLike<number> = []): Uint8Array {
  if (deviceId < 0 || deviceId > 15) throw new RangeError(`device id ${deviceId} out of range 0-15`);
  const out = new Uint8Array(HEADER_LEN + 1 + data.length + 1);
  out.set([SYSEX_START, ...KIWI_MANUFACTURER, KIWI_ID, KIWI_106_FAMILY, deviceId, cmd]);
  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (b < 0 || b > 0x7f) throw new RangeError(`data byte ${i} = ${b} is not 7-bit`);
    out[HEADER_LEN + 1 + i] = b;
  }
  out[out.length - 1] = SYSEX_END;
  return out;
}

/** Returns null for anything that is not a complete Kiwi-106 SysEx message. */
export function parseMessage(bytes: ArrayLike<number>): KiwiMessage | null {
  const n = bytes.length;
  if (n < HEADER_LEN + 2) return null;
  if (bytes[0] !== SYSEX_START || bytes[n - 1] !== SYSEX_END) return null;
  if (bytes[1] !== KIWI_MANUFACTURER[0] || bytes[2] !== KIWI_MANUFACTURER[1] || bytes[3] !== KIWI_MANUFACTURER[2]) return null;
  if (bytes[4] !== KIWI_ID || bytes[5] !== KIWI_106_FAMILY) return null;
  const data = new Uint8Array(n - HEADER_LEN - 2);
  for (let i = 0; i < data.length; i++) data[i] = bytes[HEADER_LEN + 1 + i];
  return { deviceId: bytes[6], cmd: bytes[7], data };
}

/** Splits a byte stream (a .syx file, or a MIDI input that delivered several) into SysEx messages. */
export function splitSysex(bytes: ArrayLike<number>): Uint8Array[] {
  const out: Uint8Array[] = [];
  let start = -1;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === SYSEX_START) start = i;
    else if (bytes[i] === SYSEX_END && start >= 0) {
      out.push(Uint8Array.from({ length: i - start + 1 }, (_, k) => bytes[start + k]));
      start = -1;
    }
  }
  return out;
}

// 12-bit values travel as two bytes: 000xxxxx 0yyyyyyy -> xxxxxyyyyyyy.
export const U12_MAX = 4095;

export function decodeU12(hi: number, lo: number): number {
  return ((hi & 0x1f) << 7) | (lo & 0x7f);
}

export function encodeU12(value: number): [number, number] {
  const v = Math.max(0, Math.min(U12_MAX, Math.round(value)));
  return [(v >> 7) & 0x1f, v & 0x7f];
}

// 8-bit values travel as two nibbles: 0000xxxx 0000yyyy -> xxxxyyyy.
export function decodeNibbles(hi: number, lo: number): number {
  return ((hi & 0x0f) << 4) | (lo & 0x0f);
}

export function encodeNibbles(value: number): [number, number] {
  const v = Math.max(0, Math.min(255, Math.round(value)));
  return [(v >> 4) & 0x0f, v & 0x0f];
}

export function decodeAscii(bytes: ArrayLike<number>, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    const b = bytes[offset + i];
    s += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ' ';
  }
  return s.trimEnd();
}

/** Writes `text` space-padded to `length` bytes, without accents, and '?' for what is still not printable ASCII. */
export function encodeAscii(target: Uint8Array, offset: number, length: number, text: string): void {
  const chars = Array.from(text.normalize('NFC'));
  for (let i = 0; i < length; i++) {
    const plain = (chars[i] ?? ' ').normalize('NFD').replace(/\p{M}/gu, '');
    target[offset + i] = /^[ -~]$/.test(plain) ? plain.charCodeAt(0) : 0x3f;
  }
}

/** Messages one after another, as a .syx file holds them. */
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// Universal Device Inquiry (non-realtime 7E). The Kiwi answers even with SysEx disabled.
export function deviceInquiry(channel = 0x7f): Uint8Array {
  return Uint8Array.of(0xf0, 0x7e, channel, 0x06, 0x01, 0xf7);
}

export interface InquiryReply {
  channel: number;
  programVersion: string;
  bootloaderVersion: string;
  build: number;
  deviceId: number;
}

// Reply: F0 7E <ch> 06 02 00 21 16 60 03 00 <prog maj> <prog min> <boot maj> <boot min> <build> <device id> F7
export function parseInquiryReply(bytes: ArrayLike<number>): InquiryReply | null {
  if (bytes.length < 17) return null;
  if (bytes[0] !== 0xf0 || bytes[1] !== 0x7e || bytes[3] !== 0x06 || bytes[4] !== 0x02) return null;
  if (bytes[5] !== 0x00 || bytes[6] !== 0x21 || bytes[7] !== 0x16 || bytes[8] !== KIWI_ID || bytes[9] !== KIWI_106_FAMILY) return null;
  return {
    channel: bytes[2],
    programVersion: `${bytes[11]}.${String(bytes[12]).padStart(2, '0')}`,
    bootloaderVersion: `${bytes[13]}.${String(bytes[14]).padStart(2, '0')}`,
    build: bytes[15],
    deviceId: bytes[16],
  };
}
