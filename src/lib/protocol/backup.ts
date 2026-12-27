// A full backup: the synth's own dumps in one .syx file, so that other tools can read it. It holds every
// stored patch ($06), pattern ($08) and sequence ($0a). The global settings ($02) are left out: the synth
// scrambles its settings when sent the whole block, and any SysEx tool may send a whole file.

import { GLOBAL_SIZE } from './global';
import { getPatchName, PATCH_COUNT, PATCH_SIZE, patchAddress, patchLocation, PATCHES_PER_BANK } from './patch';
import { decodePattern, decodeSequence, PATTERN_SIZE, SEQUENCE_SIZE, SLOT_COUNT } from './sequence';
import { buildMessage, Cmd, parseMessage, SYSEX_END, SYSEX_START } from './sysex';

export const STORED_KINDS = ['patch', 'pattern', 'sequence'] as const;
export type StoredKind = (typeof STORED_KINDS)[number];

interface KindSpec {
  count: number;
  size: number;
  request: number;
  dump: number;
  /** The bytes that pick a slot, leading both the request and the dump. */
  address(index: number): number[];
  timeoutMs?: number;
  name(data: Uint8Array): string;
}

export const STORED: Record<StoredKind, KindSpec> = {
  patch: { count: PATCH_COUNT, size: PATCH_SIZE, request: Cmd.RequestPatch, dump: Cmd.Patch, address: patchAddress, name: getPatchName },
  pattern: { count: SLOT_COUNT, size: PATTERN_SIZE, request: Cmd.RequestPattern, dump: Cmd.Pattern, address: (i) => [i], name: (d) => decodePattern(d).name },
  sequence: { count: SLOT_COUNT, size: SEQUENCE_SIZE, request: Cmd.RequestSequence, dump: Cmd.Sequence, address: (i) => [i], timeoutMs: 5000, name: (d) => decodeSequence(d).name },
};

/** Stored slots by index, from 0. */
export type Slots = Map<number, Uint8Array>;

export interface Backup {
  /** A file that was read holds a globals block, which is never sent. */
  holdsGlobals: boolean;
  patch: Slots;
  pattern: Slots;
  sequence: Slots;
}

export const emptyBackup = (): Backup => ({ holdsGlobals: false, patch: new Map(), pattern: new Map(), sequence: new Map() });

export function slotLabel(kind: StoredKind, index: number): string {
  if (kind !== 'patch') return `${kind} ${index + 1}`;
  const at = patchLocation(index);
  return `patch group ${at.group}, bank ${at.bank}, patch ${at.patch}`;
}

export function backupFileName(date: Date, demo = false): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `kiwi-106-${demo ? 'demo-' : ''}backup-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}.syx`;
}

export function buildBackup(backup: Backup, deviceId = 0): Uint8Array {
  const msgs: Uint8Array[] = [];
  for (const kind of STORED_KINDS) {
    const { dump, address } = STORED[kind];
    for (const [index, data] of backup[kind]) msgs.push(buildMessage(deviceId, dump, [...address(index), ...data]));
  }
  const out = new Uint8Array(msgs.reduce((n, m) => n + m.length, 0));
  let at = 0;
  for (const m of msgs) {
    out.set(m, at);
    at += m.length;
  }
  return out;
}

const DAMAGED = 'This file is cut short or damaged';
const FOREIGN = 'This is not a Kiwi-106 backup';

/** Accepts only a file made wholly of whole stored dumps and globals blocks; anything else is refused. */
export function parseBackup(bytes: Uint8Array): Backup {
  if (bytes.length === 0) throw new Error('This file is empty');
  if (bytes[0] !== SYSEX_START) throw new Error(FOREIGN);
  const backup = emptyBackup();
  let start = 0;
  while (start < bytes.length) {
    if (bytes[start] !== SYSEX_START) throw new Error(DAMAGED);
    let end = start + 1;
    while (end < bytes.length && bytes[end] < 0x80) end++;
    if (bytes[end] !== SYSEX_END) throw new Error(DAMAGED);
    add(backup, bytes.subarray(start, end + 1));
    start = end + 1;
  }
  if (STORED_KINDS.every((kind) => backup[kind].size === 0)) throw new Error('This file holds no stored sounds');
  return backup;
}

function add(backup: Backup, raw: Uint8Array): void {
  const m = parseMessage(raw);
  if (!m) throw new Error(FOREIGN);
  if (m.cmd === Cmd.GlobalDump) {
    if (m.data.length !== GLOBAL_SIZE) throw new Error(DAMAGED);
    backup.holdsGlobals = true;
    return;
  }
  const kind = STORED_KINDS.find((k) => STORED[k].dump === m.cmd);
  if (!kind) throw new Error(FOREIGN);
  const { count, size, address } = STORED[kind];
  const lead = address(0).length;
  if (m.data.length !== lead + size) throw new Error(DAMAGED);
  // A patch address is a bank and a number within it; a pattern or sequence address is the number.
  const index = kind === 'patch' ? m.data[0] * PATCHES_PER_BANK + m.data[1] : m.data[0];
  if (index >= count || (kind === 'patch' && m.data[1] >= PATCHES_PER_BANK)) throw new Error(DAMAGED);
  if (backup[kind].has(index)) throw new Error(`This file holds ${slotLabel(kind, index)} twice`);
  backup[kind].set(index, m.data.slice(lead));
}
