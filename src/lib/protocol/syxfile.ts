// .syx files of Kiwi-106 patches: a run of $06 patch dumps, the format of Kiwitechnics'
// "K106 All Groups.syx". Single edit-buffer dumps of a patch ($04) or a sequence ($14) are accepted too.

import { PATCH_COUNT, PATCH_SIZE, patchAddress, PATCHES_PER_BANK } from './patch';
import { SEQUENCE_HEADER } from './sequence';
import { buildMessage, Cmd, parseMessage, splitSysex } from './sysex';

export interface FilePatch {
  /** Memory index from the file, or null for an edit-buffer dump. */
  index: number | null;
  data: Uint8Array;
}

export interface ParsedSyx {
  patches: FilePatch[];
  /** The last edit-buffer sequence in the file, as the synth sends it: name, length, steps. */
  sequence: Uint8Array | null;
  /** Messages that are neither Kiwi-106 patches nor edit-buffer sequences, counted so the user can be told. */
  skipped: number;
}

export function parseSyx(bytes: Uint8Array): ParsedSyx {
  const patches: FilePatch[] = [];
  let sequence: Uint8Array | null = null;
  let skipped = 0;
  for (const raw of splitSysex(bytes)) {
    const m = parseMessage(raw);
    // A bank or patch number the synth does not have is not an address to write to.
    if (m?.cmd === Cmd.Patch && m.data.length >= 2 + PATCH_SIZE && m.data[1] < PATCHES_PER_BANK && m.data[0] * PATCHES_PER_BANK + m.data[1] < PATCH_COUNT) {
      patches.push({ index: m.data[0] * PATCHES_PER_BANK + m.data[1], data: m.data.slice(2, 2 + PATCH_SIZE) });
    } else if (m?.cmd === Cmd.PatchEditBuffer && m.data.length >= 2 + PATCH_SIZE) {
      patches.push({ index: null, data: m.data.slice(2, 2 + PATCH_SIZE) });
    } else if (m?.cmd === Cmd.SequenceEditBuffer && m.data.length > 1 + SEQUENCE_HEADER) {
      sequence = m.data.slice(1);
    } else skipped++;
  }
  return { patches, sequence, skipped };
}

export function buildSyx(entries: { index: number; data: Uint8Array }[], deviceId = 0): Uint8Array {
  const msgs = entries.map((e) => buildMessage(deviceId, Cmd.Patch, [...patchAddress(e.index), ...e.data]));
  const out = new Uint8Array(msgs.reduce((n, m) => n + m.length, 0));
  let o = 0;
  for (const m of msgs) {
    out.set(m, o);
    o += m.length;
  }
  return out;
}

export function buildEditBufferSyx(patch: Uint8Array, deviceId = 0): Uint8Array {
  return buildMessage(deviceId, Cmd.PatchEditBuffer, [0, 0, ...patch]);
}
