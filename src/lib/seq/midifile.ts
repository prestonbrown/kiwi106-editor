// Standard MIDI files: tracks read in as notes on the step grid, and a sequence written out as a file.

import { MAX_STEPS, NOTE_MAX, NOTE_MIN } from '../protocol/sequence';
import { cut, end, type Note, type Notes, place } from './notes';

export interface MidiTrack {
  name: string;
  notes: Note[];
  /** Notes of the file that the synth cannot hold. */
  left: number;
  /** Steps to the end of the track, rests and all. */
  length: number;
}

export interface MidiImport {
  tracks: MidiTrack[];
  /** From the first tempo in the file, null when it has none. */
  bpm: number | null;
}

/** A note as the file times it, in ticks. */
interface FileNote {
  on: number;
  off: number;
  channel: number;
  note: number;
  level: number;
}

const TICKS_PER_BEAT = 96;

const notMidi = () => new Error('Not a MIDI file');
const damaged = () => new Error('The MIDI file is damaged');

// ---- Reading ------------------------------------------------------------------------------

class Reader {
  pos = 0;
  constructor(private readonly bytes: Uint8Array) {}

  get done() {
    return this.pos >= this.bytes.length;
  }

  byte(): number {
    if (this.done) throw damaged();
    return this.bytes[this.pos++];
  }

  data(): number {
    const b = this.byte();
    if (b > 0x7f) throw damaged();
    return b;
  }

  take(count: number): Uint8Array {
    if (this.pos + count > this.bytes.length) throw damaged();
    return this.bytes.subarray(this.pos, (this.pos += count));
  }

  /** Big-endian number of `count` bytes. */
  number(count: number): number {
    return this.take(count).reduce((value, b) => value * 256 + b, 0);
  }

  /** Variable-length number: seven bits a byte, the high bit set on all but the last. */
  variable(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      value = value * 128 + (b & 0x7f);
      if (b < 0x80) return value;
    }
    throw damaged();
  }

  id(): string {
    return String.fromCharCode(...this.take(4));
  }
}

function readTrack(bytes: Uint8Array): { name: string; notes: FileNote[]; tempo: number | null; ticks: number } {
  const r = new Reader(bytes);
  const notes: FileNote[] = [];
  /** Notes still sounding, oldest first, by channel and key. */
  const open = new Map<number, FileNote[]>();
  let name = '';
  let tempo: number | null = null;
  let tick = 0;
  let running = 0;
  while (!r.done) {
    tick += r.variable();
    let status = r.byte();
    let first: number | null = null;
    if (status < 0x80) {
      if (!running) throw damaged();
      first = status;
      status = running;
    }
    if (status === 0xff) {
      const type = r.byte();
      const data = r.take(r.variable());
      if (type === 0x2f) break;
      if (type === 0x03 && !name) name = new TextDecoder().decode(data).replace(/\0/g, '').trim();
      if (type === 0x51 && data.length === 3) tempo ??= (data[0] << 16) | (data[1] << 8) | data[2] || null;
    } else if (status === 0xf0 || status === 0xf7) {
      r.take(r.variable());
    } else if (status > 0xf0) {
      throw damaged();
    } else {
      running = status;
      const kind = status & 0xf0;
      const a = first ?? r.data();
      const b = kind === 0xc0 || kind === 0xd0 ? 0 : r.data();
      if (kind !== 0x80 && kind !== 0x90) continue;
      const channel = status & 0x0f;
      const key = channel * 128 + a;
      if (kind === 0x90 && b > 0) {
        const n = { on: tick, off: -1, channel, note: a, level: b };
        notes.push(n);
        const same = open.get(key);
        if (same) same.push(n);
        else open.set(key, [n]);
      } else {
        const n = open.get(key)?.shift();
        if (n) n.off = tick;
      }
    }
  }
  // A note with no note-off sounds to the end of its track.
  for (const n of notes) if (n.off < 0) n.off = tick;
  return { name, notes, tempo, ticks: tick };
}

/** The same key in the synth's range, moved by whole octaves. */
function fold(note: number): number {
  while (note < NOTE_MIN) note += 12;
  while (note > NOTE_MAX) note -= 12;
  return note;
}

const BEATS_PER_BAR = 4;

/** Puts a track's notes on the grid, leaving out what the synth cannot hold. */
function toTrack(name: string, fileNotes: FileNote[], ticks: number, division: number, stepsPerBeat: number): MidiTrack {
  const ticksPerStep = division / stepsPerBeat;
  const bar = division * BEATS_PER_BAR;
  const first = fileNotes.reduce((least, n) => Math.min(least, n.on), Infinity);
  // A track that fits keeps its silence at the start. A longer one begins at the bar of its first note.
  const from = ticks <= MAX_STEPS * ticksPerStep ? 0 : Math.floor(first / bar) * bar;
  const byPlace = new Map<string, Note>();
  for (const n of fileNotes) {
    const step = Math.round((n.on - from) / ticksPerStep);
    if (step >= MAX_STEPS) continue;
    const length = Math.min(MAX_STEPS - step, Math.max(1, Math.round((n.off - n.on) / ticksPerStep)));
    const note = fold(n.note);
    const there = byPlace.get(`${step} ${note}`);
    // Of two notes on one key and step the longer stays.
    if (!there || there.length < length) byPlace.set(`${step} ${note}`, { step, length, note, level: n.level, slide: false });
  }
  const onGrid = [...byPlace.values()].sort((a, b) => a.step - b.step || a.note - b.note);
  let notes: Note[] = [];
  for (const n of onGrid) notes = place(notes, [n]) ?? notes;
  const length = Math.max(1, Math.min(MAX_STEPS, Math.max(Math.round((ticks - from) / ticksPerStep), ...notes.map(end))));
  return { name, notes, left: fileNotes.length - notes.length, length };
}

export function readMidiFile(bytes: Uint8Array, stepsPerBeat = 4): MidiImport {
  const r = new Reader(bytes);
  if (bytes.length < 4 || r.id() !== 'MThd') throw notMidi();
  const headerLength = r.number(4);
  if (headerLength < 6) throw damaged();
  const header = new Reader(r.take(headerLength));
  const format = header.number(2);
  const trackCount = header.number(2);
  const division = header.number(2);
  if (division & 0x8000) throw new Error('This MIDI file uses film timing, which is not supported');
  if (!division) throw damaged();

  const tracks: MidiTrack[] = [];
  let tempo: number | null = null;
  for (let read = 0; read < trackCount; ) {
    const id = r.id();
    const body = r.take(r.number(4));
    if (id !== 'MTrk') continue;
    read++;
    const track = readTrack(body);
    tempo ??= track.tempo;
    if (!track.notes.length) continue;
    const channels = [...new Set(track.notes.map((n) => n.channel))].sort((a, b) => a - b);
    if (format === 0 && channels.length > 1)
      for (const c of channels)
        tracks.push(toTrack(`Channel ${c + 1}`, track.notes.filter((n) => n.channel === c), track.ticks, division, stepsPerBeat));
    else tracks.push(toTrack(track.name, track.notes, track.ticks, division, stepsPerBeat));
  }
  return { tracks, bpm: tempo === null ? null : Math.round(6e9 / tempo) / 100 };
}

// ---- Writing ------------------------------------------------------------------------------

function variable(value: number): number[] {
  const out = [value & 0x7f];
  for (let rest = value >>> 7; rest; rest >>>= 7) out.unshift((rest & 0x7f) | 0x80);
  return out;
}

const bigEndian = (value: number, count: number) => Array.from({ length: count }, (_, i) => (value >>> (8 * (count - 1 - i))) & 0xff);

const chunk = (id: string, body: number[]) => [...[...id].map((c) => c.charCodeAt(0)), ...bigEndian(body.length, 4), ...body];

/** A format 0 file on channel 1 that ends after `length` steps. */
export function writeMidiFile(notes: Notes, length: number, options: { name: string; bpm: number; stepsPerBeat?: number }): Uint8Array {
  const tickOf = (step: number) => Math.round((step * TICKS_PER_BEAT) / (options.stepsPerBeat ?? 4));
  const kept = cut(notes, length);
  const events: { tick: number; bytes: number[] }[] = [];
  for (const n of kept) {
    // A slide overlaps the note it leaves by one tick, which is how MIDI says legato.
    // One key cannot overlap itself.
    const left = kept.filter((m) => end(m) === n.step);
    const legato = n.slide && left.length > 0 && !left.some((m) => m.note === n.note);
    events.push({ tick: tickOf(n.step) - (legato ? 1 : 0), bytes: [0x90, n.note, n.level] });
    events.push({ tick: tickOf(end(n)), bytes: [0x80, n.note, 0] });
  }
  // Note-offs (0x80) go before note-ons (0x90) on the same tick.
  events.sort((a, b) => a.tick - b.tick || a.bytes[0] - b.bytes[0]);

  const name = new TextEncoder().encode(options.name);
  const tempo = Math.min(0xffffff, Math.round(60e6 / options.bpm));
  const track = [0, 0xff, 0x03, ...variable(name.length), ...name, 0, 0xff, 0x51, 3, ...bigEndian(tempo, 3)];
  let now = 0;
  for (const e of events) {
    track.push(...variable(e.tick - now), ...e.bytes);
    now = e.tick;
  }
  track.push(...variable(tickOf(length) - now), 0xff, 0x2f, 0);
  return new Uint8Array([...chunk('MThd', [0, 0, 0, 1, ...bigEndian(TICKS_PER_BEAT, 2)]), ...chunk('MTrk', track)]);
}
