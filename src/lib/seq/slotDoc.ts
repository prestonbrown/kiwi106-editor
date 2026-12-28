// What the sequence and the pattern have in common: each is in the synth's memory, and can be stored in a slot.

import type { KiwiClient } from '../midi/client';
import type { SlotKind } from '../midi/slotNames';

/** One message the synth needs. */
export interface Transfer {
  run(client: KiwiClient): Promise<void>;
  /** Takes back what was counted as sent when `run` did not happen. Sending then stops for now. */
  missed?(): void;
}

/** What one STORE writes, taken when it is pressed. */
export interface Version {
  data: Uint8Array;
  name: string;
  /** The slot holds it now. */
  stored(slot: number): void;
}

export interface SlotDoc {
  readonly kind: SlotKind;
  readonly name: string;
  /** Slot it was opened from or stored in, from 0. Null when read from the synth's memory: that does not say. */
  slot: number | null;
  /** Changed, not stored. */
  readonly dirty: boolean;
  /** Puts on screen what the synth's memory holds. */
  adopt(data: Uint8Array, slot: number | null): void;
  /** The synth's memory may hold something else by now. */
  forget(): void;
  /** The next message the synth needs, or null when it has everything. */
  next(): Transfer | null;
  version(): Version;
  /** A slot did not keep it, and reading the slot back loaded something else over it. */
  refused(): void;
}
