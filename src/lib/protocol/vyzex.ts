// The libraries of Vyzex Kiwi-106, the editor Kiwitechnics used to hand out (.SQS, .SQC). They are IFF files, whose blocks
// hold the synth's own dumps with 7F 7F 7F in place of the maker's number.

import { PATCH_COUNT, PATCH_SIZE, PATCHES_PER_GROUP } from './patch';
import { Cmd, KIWI_106_FAMILY, KIWI_ID, KIWI_MANUFACTURER, SYSEX_END, SYSEX_START } from './sysex';
import type { ParsedSyx } from './syxfile';

/** F0, maker, two ids, device, command, two address bytes, the patch, F7. */
const PATCH_AT = 10;
const DUMP_LENGTH = PATCH_AT + PATCH_SIZE + 1;
const BLANK = [0x7f, 0x7f, 0x7f];

const hasMaker = (bytes: Uint8Array, at: number, maker: readonly number[]) => maker.every((b, i) => bytes[at + 1 + i] === b);

function isDump(bytes: Uint8Array, at: number): boolean {
  const known = hasMaker(bytes, at, BLANK) || hasMaker(bytes, at, KIWI_MANUFACTURER);
  return bytes[at] === SYSEX_START && known && bytes[at + 4] === KIWI_ID && bytes[at + 5] === KIWI_106_FAMILY;
}

/**
 * The patches in a Vyzex library, or null for any other file. They go by their order: the slot numbers in the dumps are where
 * a patch was before it was moved in Vyzex. A whole library fills all groups, and less goes to `group` (0-7) and on.
 * One patch is for the edit buffer. Sequences and patterns count as skipped.
 */
export function parseVyzex(bytes: Uint8Array, group: number): ParsedSyx | null {
  const type = String.fromCharCode(...bytes.subarray(0, 4));
  if (type !== 'LIST' && type !== 'FORM') return null;
  const stored: Uint8Array[] = [];
  const edited: Uint8Array[] = [];
  let skipped = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (!isDump(bytes, i)) continue;
    const cmd = bytes[i + 7];
    // With the maker's number in place it is a form Vyzex fills in to send one, not a stored one.
    if ((cmd === Cmd.Sequence || cmd === Cmd.Pattern) && hasMaker(bytes, i, BLANK)) skipped++;
    if (cmd !== Cmd.Patch && cmd !== Cmd.PatchEditBuffer) continue;
    const dump = bytes.subarray(i, i + DUMP_LENGTH);
    // Vyzex keeps its requests in the same files. They end before a patch would.
    if (dump.length < DUMP_LENGTH || dump[DUMP_LENGTH - 1] !== SYSEX_END || dump.subarray(1, -1).some((b) => b > 0x7f)) continue;
    (cmd === Cmd.Patch ? stored : edited).push(dump.slice(PATCH_AT, PATCH_AT + PATCH_SIZE));
    i += DUMP_LENGTH - 1;
  }
  const patches = stored.length ? stored : edited;
  const first = patches.length === PATCH_COUNT ? 0 : group * PATCHES_PER_GROUP;
  if (patches.length > PATCH_COUNT - first) {
    throw new Error(`${patches.length} Vyzex patches do not fit from group ${group + 1}. Nothing imported.`);
  }
  return { patches: patches.map((data, i) => ({ index: patches.length === 1 ? null : first + i, data })), sequence: null, skipped };
}
