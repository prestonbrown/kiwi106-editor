// The pattern on screen, and whether the synth has it.

import { sameBytes } from '../midi/slotNames';
import { decodePattern, encodePattern, type Pattern, PATTERN_SECTIONS } from '../protocol/sequence';
import type { SlotDoc, Transfer, Version } from './slotDoc';

const emptyPattern = (): Pattern => ({ name: '', sections: Array(PATTERN_SECTIONS).fill(true), length: PATTERN_SECTIONS });

export class PatternDoc implements SlotDoc {
  readonly kind = 'pattern';
  pattern = $state.raw<Pattern>(emptyPattern());
  slot = $state<number | null>(null);
  dirty = $state(false);
  private unsent = false;

  get name(): string {
    return this.pattern.name;
  }

  adopt(data: Uint8Array, slot: number | null): void {
    // A slot never written to is all zeros.
    this.pattern = data.some((b) => b) ? decodePattern(data) : emptyPattern();
    this.slot = slot;
    this.dirty = this.unsent = false;
  }

  /** An edit on screen. */
  show(pattern: Pattern): void {
    if (pattern !== this.pattern) [this.pattern, this.dirty, this.unsent] = [pattern, true, true];
  }

  /** An unstored pattern goes to the synth again. One that is stored is read from it instead. */
  forget(): void {
    if (this.dirty) this.unsent = true;
  }

  stillHolds(data: Uint8Array, before: Pattern): boolean {
    return sameBytes(data, encodePattern(before));
  }

  next(): Transfer | null {
    if (!this.unsent) return null;
    this.unsent = false;
    return { run: (c) => c.sendPatternEditBuffer(encodePattern(this.pattern)) };
  }

  version(): Version {
    const { pattern } = this;
    return {
      data: encodePattern(pattern),
      name: pattern.name,
      stored: (slot) => ([this.slot, this.dirty] = [slot, this.pattern !== pattern]),
    };
  }

  refused(): void {
    this.dirty = this.unsent = true;
  }
}
