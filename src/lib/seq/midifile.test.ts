import { describe, expect, it } from 'vitest';
import { readMidiFile, writeMidiFile } from './midifile';
import type { Note } from './notes';

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (id: string, body: number[]) => [...ascii(id), ...u32(body.length), ...body];
/** 96 ticks per beat unless said otherwise, so a step is 24 ticks (0x18). */
const header = (format: number, tracks: number, division = [0, 96]) => chunk('MThd', [0, format, 0, tracks, ...division]);
const endOfTrack = [0, 0xff, 0x2f, 0];
const track = (...events: number[]) => chunk('MTrk', [...events, ...endOfTrack]);
const file = (format: number, ...tracks: number[][]) => new Uint8Array([...header(format, tracks.length), ...tracks.flat()]);
const note = (step: number, key: number, length = 1, level = 100): Note => ({ step, note: key, length, level, slide: false });
const notesOf = (...events: number[]) => readMidiFile(file(0, track(...events))).tracks[0].notes;

describe('reading', () => {
  it('follows running status and takes velocity 0 as note-off', () => {
    const got = notesOf(0, 0x90, 60, 100, 0x30, 60, 0, 0, 64, 80, 0x18, 64, 0);
    expect(got).toEqual([note(0, 60, 2), note(2, 64, 1, 80)]);
  });

  it('keeps the distance to the file start and rounds to the nearest step', () => {
    // On at tick 200 (8.33 steps), off 62 ticks later (2.58 steps). Then a very short one.
    const got = notesOf(0x81, 0x48, 0x90, 60, 100, 62, 0x80, 60, 0, 2, 0x90, 62, 100, 1, 0x80, 62, 0);
    expect(got).toEqual([note(8, 60, 3), note(11, 62, 1)]);
  });

  it('uses the file division and the steps per beat asked for', () => {
    // 480 ticks per beat, two steps per beat: a beat of sound is two steps.
    const bytes = new Uint8Array([...header(0, 1, [0x01, 0xe0]), ...track(0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0)]);
    expect(readMidiFile(bytes, 2).tracks[0].notes).toEqual([note(0, 60, 2)]);
  });

  it('skips sysex, other meta events, other channel messages and unknown chunks', () => {
    const events = [0, 0xf0, 3, 1, 2, 0xf7, 0, 0xff, 0x01, 2, 65, 66, 0, 0xc0, 5, 0, 0xb0, 7, 100, 0, 0xe0, 0, 64];
    const body = track(...events, 0, 0x90, 60, 100, 0x18, 0x80, 60, 64);
    const bytes = new Uint8Array([...header(0, 1), ...chunk('XFIH', [1, 2, 3]), ...body]);
    expect(readMidiFile(bytes).tracks).toEqual([{ name: '', notes: [note(0, 60)], left: 0, length: 1 }]);
  });

  it('ends a note with no note-off where its track ends', () => {
    const bytes = file(0, chunk('MTrk', [0, 0x90, 60, 100, 0x60, 0xff, 0x2f, 0]));
    expect(readMidiFile(bytes).tracks[0].notes).toEqual([note(0, 60, 4)]);
  });

  it('reads the named tracks and the first tempo of a format 1 file', () => {
    const tempo = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0x18, 0xff, 0x51, 3, 0x0f, 0x42, 0x40];
    const bass = [0, 0xff, 0x03, 4, ...ascii('Bass'), 0, 0x90, 40, 90, 0x18, 0x80, 40, 0];
    const lead = [0, 0xff, 0x03, 4, ...ascii('Lead'), 0, 0x91, 72, 70, 0, 0x92, 76, 70, 0x18, 0x81, 72, 0, 0, 0x82, 76, 0];
    const got = readMidiFile(file(1, track(...tempo), track(...bass), track(...lead)));
    expect(got.bpm).toBe(120);
    expect(got.tracks).toEqual([
      { name: 'Bass', notes: [note(0, 40, 1, 90)], left: 0, length: 1 },
      { name: 'Lead', notes: [note(0, 72, 1, 70), note(0, 76, 1, 70)], left: 0, length: 1 },
    ]);
  });

  it('has no tempo when the file gives none', () => {
    expect(readMidiFile(file(0, track(0, 0x90, 60, 100))).bpm).toBeNull();
  });

  it('splits a format 0 file by channel, drums included', () => {
    const got = readMidiFile(file(0, track(0, 0x99, 36, 100, 0, 0x90, 60, 100, 0x18, 0x89, 36, 0, 0, 0x80, 60, 0)));
    expect(got.tracks).toEqual([
      { name: 'Channel 1', notes: [note(0, 60)], left: 0, length: 1 },
      { name: 'Channel 10', notes: [note(0, 36)], left: 0, length: 1 },
    ]);
  });

  it('moves notes by whole octaves into the range of the synth', () => {
    const got = notesOf(0, 0x90, 31, 100, 0x18, 31, 0, 0, 97, 100, 0x18, 97, 0, 0, 0, 100, 0x18, 0, 0, 0, 127, 100);
    expect(got.map((n) => n.note)).toEqual([43, 85, 36, 91]);
  });

  it('leaves out the seventh note on a step', () => {
    const chord = [60, 61, 62, 63, 64, 65, 66].flatMap((k) => [0, 0x90, k, 100]);
    const got = readMidiFile(file(0, track(...chord, 0x18, 0x80, 60, 0))).tracks[0];
    expect(got.notes.map((n) => n.note)).toEqual([60, 61, 62, 63, 64, 65]);
    expect(got.left).toBe(1);
  });

  it('trims a note when its key is struck again', () => {
    const got = readMidiFile(file(0, track(0, 0x90, 60, 100, 0x30, 60, 100, 0x30, 0x80, 60, 0, 0x18, 60, 0))).tracks[0];
    expect(got.notes).toEqual([note(0, 60, 2), note(2, 60, 3)]);
    expect(got.left).toBe(0);
  });

  it('keeps the longer of two notes that fold onto one key and step', () => {
    const got = readMidiFile(file(0, track(0, 0x90, 98, 100, 0, 86, 100, 0x18, 86, 0, 0x18, 98, 0))).tracks[0];
    expect(got.notes).toEqual([note(0, 86, 2)]);
    expect(got.left).toBe(1);
  });

  it('cuts at step 124 and leaves out what starts there or later', () => {
    // Step 122 is tick 2928, step 124 is tick 2976. The first note is in bar 1.
    const events = [0, 0x90, 50, 100, 0x18, 50, 0, 0x96, 0x58, 60, 100, 0x30, 62, 100, 0x30, 0x80, 60, 0, 0, 62, 0];
    const got = readMidiFile(file(0, track(...events))).tracks[0];
    expect(got.notes).toEqual([note(0, 50), note(122, 60, 2)]);
    expect([got.left, got.length]).toEqual([1, 124]);
  });

  it('begins a track longer than the grid at the bar of its first note', () => {
    // The first note is on step 146: bar 10 begins on step 144.
    const got = readMidiFile(file(0, track(0x9b, 0x30, 0x90, 60, 100, 0x18, 60, 0))).tracks[0];
    expect(got.notes).toEqual([note(2, 60)]);
    expect(got.left).toBe(0);
  });

  it('keeps rests at the start and the end', () => {
    const got = readMidiFile(writeMidiFile([note(20, 60)], 32, { name: 'x', bpm: 120 })).tracks[0];
    expect([got.notes, got.length]).toEqual([[note(20, 60)], 32]);
  });

  it('reads tens of thousands of notes with no end at once', () => {
    const start = performance.now();
    readMidiFile(file(0, chunk('MTrk', [0, 0x90, ...Array.from({ length: 60000 }, () => [60, 100, 0]).flat().slice(0, -1), ...endOfTrack])));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('drops tracks with no notes', () => {
    const got = readMidiFile(file(1, track(), track(0, 0x90, 60, 100)));
    expect(got.tracks).toHaveLength(1);
  });

  it('refuses what is not a MIDI file', () => {
    expect(() => readMidiFile(new Uint8Array(ascii('RIFF0000WAVE')))).toThrow('Not a MIDI file');
    expect(() => readMidiFile(new Uint8Array())).toThrow('Not a MIDI file');
  });

  it('refuses a damaged file', () => {
    const good = file(0, track(0, 0x90, 60, 100, 0x18, 0x80, 60, 0));
    expect(() => readMidiFile(good.subarray(0, good.length - 3))).toThrow('The MIDI file is damaged');
    expect(() => readMidiFile(good.subarray(0, 14))).toThrow('The MIDI file is damaged');
    expect(() => readMidiFile(good.subarray(0, 9))).toThrow('The MIDI file is damaged');
    // A data byte with no status before it, and an event cut off inside a whole chunk.
    expect(() => readMidiFile(file(0, track(0, 60, 100)))).toThrow('The MIDI file is damaged');
    expect(() => readMidiFile(file(0, chunk('MTrk', [0, 0x90, 60])))).toThrow('The MIDI file is damaged');
  });

  it('refuses film timing', () => {
    const bytes = new Uint8Array([...header(0, 1, [0xe7, 0x28]), ...track()]);
    expect(() => readMidiFile(bytes)).toThrow('This MIDI file uses film timing, which is not supported');
  });
});

describe('writing', () => {
  const options = { name: 'Riff', bpm: 120 };

  it('writes one track with a name, tempo, offs before ons and an end at the length', () => {
    const got = writeMidiFile([note(0, 60), note(1, 62, 1, 80)], 8, options);
    const events = [0, 0xff, 0x03, 4, ...ascii('Riff'), 0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20];
    events.push(0, 0x90, 60, 100, 0x18, 0x80, 60, 0, 0, 0x90, 62, 80, 0x18, 0x80, 62, 0);
    // Tick 192 is the end, 144 after the last note.
    events.push(0x81, 0x10, 0xff, 0x2f, 0);
    expect([...got]).toEqual([...header(0, 1), ...chunk('MTrk', events)]);
  });

  it('starts a slide one tick before the note it leaves ends', () => {
    const got = [...writeMidiFile([note(0, 60), { ...note(1, 62), slide: true }], 2, options)];
    const from = got.indexOf(0x90);
    expect(got.slice(from, -4)).toEqual([0x90, 60, 100, 23, 0x90, 62, 100, 1, 0x80, 60, 0, 24, 0x80, 62, 0]);
  });

  it('does not overlap a slide to the same key', () => {
    const got = [...writeMidiFile([note(0, 60), { ...note(1, 60), slide: true }], 2, options)];
    const from = got.indexOf(0x90);
    expect(got.slice(from, -4)).toEqual([0x90, 60, 100, 24, 0x80, 60, 0, 0, 0x90, 60, 100, 24, 0x80, 60, 0]);
  });

  it('cuts notes at the length', () => {
    const got = readMidiFile(writeMidiFile([note(0, 60, 8), note(6, 62)], 4, options));
    expect(got.tracks[0].notes).toEqual([note(0, 60, 4)]);
  });

  it('reads back what it wrote, with slides as plain notes', () => {
    const chord = [note(4, 60, 4, 1), note(4, 64, 4, 127), note(4, 67, 4)];
    const written = [note(0, 32, 2), { ...note(2, 96, 2), slide: true }, ...chord, note(123, 48)];
    const got = readMidiFile(writeMidiFile(written, 124, { name: 'Säge', bpm: 133 }));
    expect(got.bpm).toBe(133);
    expect(got.tracks).toEqual([{ name: 'Säge', notes: written.map((n) => ({ ...n, slide: false })), left: 0, length: 124 }]);
  });

  it('reads back at another step size', () => {
    const written = [note(0, 60, 3), note(3, 62)];
    const got = readMidiFile(writeMidiFile(written, 8, { ...options, stepsPerBeat: 8 }), 8);
    expect(got.tracks[0].notes).toEqual(written);
  });
});
