// Kiwi-106 patterns ($08, 29 bytes) and sequences ($0a, 1659 bytes), from manual v207 and the field notes.

import { decodeAscii, encodeAscii } from './sysex';

export const NAME_LENGTH = 20;
export const SLOT_COUNT = 8;

// ---- Patterns -----------------------------------------------------------------------------

export const PATTERN_SIZE = 29;
export const PATTERN_SECTIONS = 16;
const PATTERN_LENGTH_OFFSET = 0x1c;

export interface Pattern {
  name: string;
  /** One flag per section, section 1 first: true when that section sounds. */
  sections: boolean[];
  /** Number of sections played, 2-16. */
  length: number;
}

// Bytes $14-$17 hold four sections each, section 16 in bit 3 of $14 down to section 1 in bit 0 of $17.
function sectionBit(section: number): { byte: number; bit: number } {
  return { byte: 0x17 - Math.floor(section / 4), bit: section % 4 };
}

export function decodePattern(data: ArrayLike<number>): Pattern {
  const sections: boolean[] = [];
  for (let s = 0; s < PATTERN_SECTIONS; s++) {
    const { byte, bit } = sectionBit(s);
    sections.push(((data[byte] >> bit) & 1) === 1);
  }
  return { name: decodeAscii(data, 0, NAME_LENGTH), sections, length: (data[PATTERN_LENGTH_OFFSET] & 0x0f) + 1 };
}

export function encodePattern(p: Pattern): Uint8Array {
  const out = new Uint8Array(PATTERN_SIZE);
  encodeAscii(out, 0, NAME_LENGTH, p.name);
  p.sections.forEach((on, s) => {
    if (!on) return;
    const { byte, bit } = sectionBit(s);
    out[byte] |= 1 << bit;
  });
  out[PATTERN_LENGTH_OFFSET] = Math.max(1, Math.min(15, p.length - 1));
  return out;
}

// ---- Sequences ----------------------------------------------------------------------------

export const SEQUENCE_SIZE = 1659;
export const MAX_STEPS = 124;
export const STEP_SIZE = 13;
export const VOICES = 6;
const SEQ_LENGTH_OFFSET = 0x14;
const STEPS_OFFSET = 0x2f;
/** Bytes before the first step: name, length and settings. */
export const SEQUENCE_HEADER = STEPS_OFFSET;
/** A note value the synth takes for a rest. */
const REST_NOTE = 127;
export const NOTE_MIN = 32;
export const NOTE_MAX = 96;

export interface SeqStep {
  /** MIDI note per voice. 0 with its tie set is a rest; 0 without lets the voice's last note sound on. */
  notes: number[];
  ties: boolean[];
  levels: number[];
}

export interface Sequence {
  name: string;
  steps: SeqStep[];
  /** Bytes the editor does not interpret, kept so a round trip changes nothing it did not touch. */
  raw: Uint8Array;
}

/** A rest on every voice. */
export function emptyStep(): SeqStep {
  return { notes: Array(VOICES).fill(0), ties: Array(VOICES).fill(true), levels: Array(VOICES).fill(0) };
}

/** The voice is silent from this step on. */
export const isRest = (s: SeqStep, voice: number): boolean => (s.notes[voice] === 0 && s.ties[voice]) || s.notes[voice] === REST_NOTE;
/** The voice goes on with what it was doing. */
export const isHold = (s: SeqStep, voice: number): boolean => s.notes[voice] === 0 && !s.ties[voice];

export function decodeStep(data: ArrayLike<number>, offset: number): SeqStep {
  const notes: number[] = [];
  const ties: boolean[] = [];
  const levels: number[] = [];
  const tieByte = data[offset + 6];
  for (let v = 0; v < VOICES; v++) {
    notes.push(data[offset + v] & 0x7f);
    // "Byte 7 00abcdef, a-f is tie bits 1-6": voice 1 is the high bit.
    ties.push(((tieByte >> (VOICES - 1 - v)) & 1) === 1);
    levels.push(data[offset + 7 + v] & 0x7f);
  }
  return { notes, ties, levels };
}

export function encodeStep(step: SeqStep, target: Uint8Array, offset: number): void {
  let tieByte = 0;
  for (let v = 0; v < VOICES; v++) {
    target[offset + v] = step.notes[v] & 0x7f;
    if (step.ties[v]) tieByte |= 1 << (VOICES - 1 - v);
    target[offset + 7 + v] = step.levels[v] & 0x7f;
  }
  target[offset + 6] = tieByte;
}

/** Steps played. The length byte counts from zero. */
export const sequenceLength = (data: Uint8Array): number => Math.min((data[SEQ_LENGTH_OFFSET] & 0x7f) + 1, MAX_STEPS);

export function getSequenceName(data: Uint8Array): string {
  return decodeAscii(data, 0, NAME_LENGTH);
}

/** Decodes as many whole steps as the payload holds, which covers dumps shorter than SEQUENCE_SIZE. */
export function decodeSequence(data: Uint8Array): Sequence {
  const stepsInPayload = Math.max(0, Math.floor((data.length - STEPS_OFFSET) / STEP_SIZE));
  const length = Math.min(sequenceLength(data), stepsInPayload);
  const steps: SeqStep[] = [];
  for (let i = 0; i < length; i++) steps.push(decodeStep(data, STEPS_OFFSET + i * STEP_SIZE));
  return { name: getSequenceName(data), steps, raw: data.slice() };
}

/** The format cannot express an empty sequence: one with no steps is written as a single silent step. */
export function encodeSequence(seq: Sequence, size = seq.raw.length || SEQUENCE_SIZE): Uint8Array {
  const out = new Uint8Array(size);
  out.set(seq.raw.subarray(0, size));
  encodeAscii(out, 0, NAME_LENGTH, seq.name);
  const maxSteps = Math.min(MAX_STEPS, Math.floor((size - STEPS_OFFSET) / STEP_SIZE));
  const steps = seq.steps.slice(0, maxSteps);
  out[SEQ_LENGTH_OFFSET] = Math.max(0, steps.length - 1);
  for (let i = 0; i < maxSteps; i++) encodeStep(i < steps.length ? steps[i] : emptyStep(), out, STEPS_OFFSET + i * STEP_SIZE);
  return out;
}
