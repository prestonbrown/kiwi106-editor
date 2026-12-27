// The names of the synth's patterns and sequences. Reading a stored one also loads it into the
// synth's edit buffer, so only readStoredNames does that, and it puts the edit buffers back. The edit
// buffers do not follow the patch's slot number, so their names say nothing about a slot.

import { decodePattern, decodeSequence, PATTERN_SIZE, SEQUENCE_SIZE, SLOT_COUNT } from '../protocol/sequence';
import type { KiwiClient } from './client';

export type SlotKind = 'pattern' | 'sequence';

/** The patch parameter that picks a slot: 0 for none, 1-8. */
export const SLOT_PARAM = { pattern: 'loadPattern', sequence: 'loadSequence' } as const satisfies Record<SlotKind, string>;

/** The readout for a slot: its number and name, or the number alone until its stored slot has been read. */
export function slotText(kind: SlotKind, slot: number, stored: readonly (string | null)[]): string {
  if (slot === 0) return `-: No ${kind}`;
  const name = stored[slot - 1];
  return name ? `${slot}: ${name}` : `${slot}`;
}

export interface EditBuffers {
  pattern: Uint8Array;
  sequence: Uint8Array;
}

/** Both edit buffers. Fails on a dump of the wrong size, which could not be sent back faithfully. */
export async function saveEditBuffers(client: KiwiClient): Promise<EditBuffers> {
  const pattern = await client.getPatternEditBuffer();
  const sequence = await client.getSequenceEditBuffer();
  if (pattern.length !== PATTERN_SIZE) throw new Error(`The pattern dump is ${pattern.length} bytes, not ${PATTERN_SIZE}`);
  if (sequence.length !== SEQUENCE_SIZE) throw new Error(`The sequence dump is ${sequence.length} bytes, not ${SEQUENCE_SIZE}`);
  return { pattern, sequence };
}

export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Sends both edit buffers, then reads them back: only that shows they arrived. */
export async function restoreEditBuffers(client: KiwiClient, saved: EditBuffers): Promise<void> {
  try {
    await Promise.all([client.sendPatternEditBuffer(saved.pattern), client.sendSequenceEditBuffer(saved.sequence)]);
    const now = await saveEditBuffers(client);
    if (sameBytes(now.pattern, saved.pattern) && sameBytes(now.sequence, saved.sequence)) return;
  } catch {
    // Reported below, whatever the cause.
  }
  throw new Error(NOT_PUT_BACK);
}

export const NOT_PUT_BACK = 'Pattern and sequence edits were not put back';

export interface ReadHooks {
  canceled(): boolean;
  /** False once the connection is closed; nothing more is sent on it. */
  connected(): boolean;
  /** The edit buffers are about to be overwritten; keep this copy until `restored`. */
  saved(buffers: EditBuffers): void;
  restored(): void;
  name(kind: SlotKind, slot: number, name: string): void;
}

/**
 * Reads the name in every stored slot. Both edit buffers are saved first and sent back afterward,
 * whether the reading finishes, fails or is canceled. No stored slot is written.
 */
export async function readStoredNames(client: KiwiClient, hooks: ReadHooks): Promise<void> {
  const before = await saveEditBuffers(client);
  if (hooks.canceled()) return;
  hooks.saved(before);
  try {
    for (let slot = 1; slot <= SLOT_COUNT && !hooks.canceled(); slot++) {
      hooks.name('pattern', slot, decodePattern(await client.getPattern(slot - 1)).name);
      if (hooks.canceled()) break;
      hooks.name('sequence', slot, decodeSequence(await client.getSequence(slot - 1)).name);
    }
  } finally {
    if (!hooks.connected()) throw new Error(NOT_PUT_BACK);
    await restoreEditBuffers(client, before);
    hooks.restored();
  }
}
