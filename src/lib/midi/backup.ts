// Reads and writes every stored slot for a full backup. Reading a stored slot also loads it into the
// synth's edit buffer, so the caller saves and puts back what was there (app.slotJob).

import { type Backup, emptyBackup, STORED, STORED_KINDS, type StoredKind, slotLabel } from '../protocol/backup';
import { GLOBAL_PARAM_BY_ID, isGlobalSize } from '../protocol/global';
import { getParam, PATCH_PARAM_BY_ID, setParam } from '../protocol/patch';
import { Cmd } from '../protocol/sysex';
import { isWhole, type KiwiClient, TimeoutError, TRIES } from './client';
import { sameBytes } from './slotNames';

/** This many slots in a row without a good reply means the synth is gone, not that one reply was lost. */
const GIVE_UP_AFTER = 3;
const PROTECT = GLOBAL_PARAM_BY_ID.get('memoryUnprotected')!;
export const PROTECT_ON = 'Memory protect is on (switch on the back).';

export interface JobHooks {
  canceled(): boolean;
  progress(done: number, total: number): void;
}

/** A reply whose length `fits`, asked for again while it is missing or damaged; null if it never comes. */
async function readWhole(client: KiwiClient, request: number, address: number[], dump: number, fits: (length: number) => boolean, timeoutMs?: number): Promise<Uint8Array | null> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    try {
      const data = await client.requestDump(request, address, dump, timeoutMs);
      if (fits(data.length) && isWhole(data, data.length)) return data;
    } catch (e) {
      if (!(e instanceof TimeoutError)) throw e;
    }
  }
  return null;
}

const readSlot = (client: KiwiClient, kind: StoredKind, index: number) => {
  const { request, address, dump, size, timeoutMs } = STORED[kind];
  return readWhole(client, request, address(index), dump, (length) => length === size, timeoutMs);
};

/**
 * A slot as two replies in a row give it; null if they never agree or never come. About one reply in
 * thousands is whole but holds a few wrong values, and SysEx carries no checksum to show it.
 */
export async function readSurely(client: KiwiClient, kind: StoredKind, index: number): Promise<Uint8Array | null> {
  let last = await readSlot(client, kind, index);
  for (let attempt = 0; last && attempt < TRIES; attempt++) {
    const again = await readSlot(client, kind, index);
    if (again && sameBytes(again, last)) return again;
    last = again;
  }
  return null;
}

const readGlobals = (client: KiwiClient) => readWhole(client, Cmd.RequestGlobalDump, [], Cmd.GlobalDump, isGlobalSize);

const protects = (globals: Uint8Array | null) => globals !== null && getParam(globals, PROTECT) === 0;

/** Whether the synth says its rear switch protects the memory. */
export const memoryProtected = async (client: KiwiClient): Promise<boolean> => protects(await readGlobals(client));

export interface BackupRead {
  /** Everything stored; null if canceled or if anything is missing. */
  backup: Backup | null;
  /** The global settings, which are not part of the backup; null if they could not be read. */
  globals: Uint8Array | null;
  /** What never gave a good reply. */
  failed: string[];
  /** Reading stopped early because the synth stopped answering. */
  gaveUp: boolean;
}

export async function readBackup(client: KiwiClient, hooks: JobHooks): Promise<BackupRead> {
  const backup = emptyBackup();
  const failed: string[] = [];
  const total = STORED_KINDS.reduce((n, kind) => n + STORED[kind].count, 0);
  let done = 0;
  let inARow = 0;
  const count = (label: string, data: Uint8Array | null) => {
    inARow = data ? 0 : inARow + 1;
    if (!data) failed.push(label);
    hooks.progress(++done, total);
  };
  const stop = (gaveUp: boolean): BackupRead => ({ backup: null, globals: null, failed, gaveUp });

  if (hooks.canceled()) return stop(false);
  const globals = await readGlobals(client);
  for (const kind of STORED_KINDS) {
    for (let index = 0; index < STORED[kind].count; index++) {
      if (hooks.canceled()) return stop(false);
      if (inARow >= GIVE_UP_AFTER) return stop(true);
      const data = await readSurely(client, kind, index);
      if (data) backup[kind].set(index, data);
      count(slotLabel(kind, index), data);
    }
  }
  if (hooks.canceled()) return stop(false);
  return failed.length ? stop(false) : { backup, globals, failed, gaveUp: false };
}

function store(client: KiwiClient, kind: StoredKind, index: number, data: Uint8Array): Promise<void> {
  if (kind === 'patch') return client.storePatch(index, data);
  return kind === 'pattern' ? client.storePattern(index, data) : client.storeSequence(index, data);
}

export interface Written {
  /** What the slot reads back as; null if that is unknown. */
  stored: Uint8Array | null;
  /** The slot holds what was sent, apart from `adjusted`. */
  ok: boolean;
  /** Settings the synth set its own way while storing, by label. */
  adjusted: string[];
}

/**
 * What the synth may set its own way when it stores a patch: it zeroes the portamento rate while the
 * switch is off (manual p. 19) and turns the switch off when a whole patch arrives. Kiwitechnics' bank
 * file holds 0 as every sequence transpose, where a synth loaded with those patches holds 12.
 */
const ADJUSTABLE = (['portamentoRate', 'portamento', 'seqTranspose'] as const).map((id) => PATCH_PARAM_BY_ID.get(id)!);

const SEQUENCER = PATCH_PARAM_BY_ID.get('seqEnable')!;
const NAMED_SEQUENCE = PATCH_PARAM_BY_ID.get('loadSequence')!;

/** The settings that differ if the synth could have changed them itself; null if anything else differs. */
function adjustedSettings(sent: Uint8Array, stored: Uint8Array): string[] | null {
  const expected = sent.slice();
  const labels = new Set<string>();
  // With the sequencer on, the synth stores the number of the sequence it has loaded, so none cannot be stored.
  const none = getParam(sent, SEQUENCER) === 1 && getParam(sent, NAMED_SEQUENCE) === 0;
  for (const p of none ? [...ADJUSTABLE, NAMED_SEQUENCE] : ADJUSTABLE) {
    const now = getParam(stored, p);
    if (getParam(sent, p) === now) continue;
    setParam(expected, p, now);
    labels.add(p.label);
  }
  return sameBytes(stored, expected) ? [...labels] : null;
}

/**
 * Has the synth load the sequence a patch names, if its sequencer is on: storing such a patch keeps the number
 * of the loaded sequence, not the one sent. This replaces the sequence edit buffer.
 */
async function loadNamedSequence(client: KiwiClient, patch: Uint8Array): Promise<void> {
  const slot = getParam(patch, NAMED_SEQUENCE);
  if (getParam(patch, SEQUENCER) === 1 && slot > 0) await client.getSequence(slot - 1);
}

/**
 * Stores one slot and reads it back: the synth answers no write, so only that shows it took. Both are
 * asked for at once, so nothing else reaches the synth between them. `isProtected` settles whether a slot
 * that differs only in settings the synth adjusts was written or left as it was.
 */
export async function verifiedWrite(
  client: KiwiClient,
  kind: StoredKind,
  index: number,
  data: Uint8Array,
  isProtected: () => Promise<boolean> = () => memoryProtected(client),
): Promise<Written> {
  const [, , first] = await Promise.all([
    // Without an answer the sequence may still have loaded; the read back tells.
    kind === 'patch' ? loadNamedSequence(client, data).catch(() => {}) : null,
    store(client, kind, index, data),
    readSlot(client, kind, index),
  ]);
  const stored = !first || sameBytes(first, data) ? first : await readSurely(client, kind, index);
  if (!stored) return { stored, ok: false, adjusted: [] };
  if (sameBytes(stored, data)) return { stored, ok: true, adjusted: [] };
  const adjusted = kind === 'patch' ? adjustedSettings(data, stored) : null;
  if (!adjusted || (await isProtected())) return { stored, ok: false, adjusted: [] };
  return { stored, ok: true, adjusted };
}

/** What to tell the user about a slot that does not hold what was sent. */
export async function whyNotStored(client: KiwiClient, written: Written): Promise<string> {
  if (!written.stored) return 'Not checked: the Kiwi-106 did not answer.';
  return (await memoryProtected(client)) ? PROTECT_ON : 'Not stored: the slot still holds something else.';
}

export interface RestoreHooks extends JobHooks {
  /** A slot has been written and checked. */
  wrote(kind: StoredKind, index: number, written: Written): void;
}

export interface RestoreResult {
  total: number;
  /** Slots written and read back as sent. */
  verified: number;
  differ: string[];
  /** Written, but the read back never came. */
  unchecked: string[];
  /** Why writing ended before every slot was done. */
  stopped: 'canceled' | 'protected' | 'silent' | null;
}

/** Writes the chosen kinds to their slots and reads each back. The globals are never written. */
export async function writeBackup(client: KiwiClient, backup: Backup, kinds: readonly StoredKind[], hooks: RestoreHooks): Promise<RestoreResult> {
  const slots = STORED_KINDS.filter((kind) => kinds.includes(kind)).flatMap((kind) =>
    [...backup[kind]].sort(([a], [b]) => a - b).map(([index, data]) => ({ kind, index, data })),
  );
  const result: RestoreResult = { total: slots.length, verified: 0, differ: [], unchecked: [], stopped: null };
  const protect = await memoryProtected(client);
  let silent = 0;
  let done = 0;
  for (const { kind, index, data } of slots) {
    if (hooks.canceled()) result.stopped = 'canceled';
    else if (silent >= GIVE_UP_AFTER) result.stopped = 'silent';
    if (result.stopped) break;
    const written = await verifiedWrite(client, kind, index, data, async () => protect);
    const { stored, ok } = written;
    hooks.wrote(kind, index, written);
    silent = stored ? 0 : silent + 1;
    if (!stored) result.unchecked.push(slotLabel(kind, index));
    else if (ok) result.verified++;
    else {
      result.differ.push(slotLabel(kind, index));
      // The switch is only believed once a write has visibly not taken.
      if (protect) result.stopped = 'protected';
    }
    hooks.progress(++done, slots.length);
    if (result.stopped) break;
  }
  return result;
}
