// Notes as they are played: the editor's and the host track's on the synth, and the synth's own.

import type { KiwiClient } from './midi/client';

/** What playing notes needs from the app, asked for when it is used. */
export interface NoteHost {
  client(): KiwiClient | null;
  /** MIDI channel the synth listens on, 0-15. */
  channel(): number;
  /** Sends bytes to the synth at once. */
  play(client: KiwiClient, bytes: Uint8Array): void;
}

export class LiveNotes {
  private trackNotes = new Set<number>();
  private playedListeners = new Set<(note: number, on: boolean) => void>();
  private synthListeners = new Set<(note: number, on: boolean, at: number, channel: number) => void>();
  /** The keys held down, with the channel each was played on. */
  private held = new Map<number, number>();

  constructor(private readonly host: NoteHost) {}

  /** Calls back for each note the editor, or the host's track in the plugin, plays on the synth. */
  onPlayed(listener: (note: number, on: boolean) => void): void {
    this.playedListeners.add(listener);
  }

  /** Calls back for each note the synth sends, from its keys or its sequencer. */
  onSynth(listener: (note: number, on: boolean, at: number, channel: number) => void): void {
    this.synthListeners.add(listener);
  }

  /** Takes a message the synth has sent; only notes are told on. */
  received(bytes: Uint8Array, at: number): void {
    const kind = bytes[0] & 0xf0;
    if (kind !== 0x90 && kind !== 0x80) return;
    for (const l of this.synthListeners) l(bytes[1], kind === 0x90 && bytes[2] > 0, at, bytes[0] & 0x0f);
  }

  noteOn(note: number, velocity: number): void {
    const client = this.host.client();
    if (!client) return;
    const channel = this.host.channel();
    this.held.set(note, channel);
    this.host.play(client, Uint8Array.of(0x90 | channel, note & 0x7f, velocity));
    for (const l of this.playedListeners) l(note, true);
  }

  noteOff(note: number): void {
    const channel = this.held.get(note) ?? this.host.channel();
    this.held.delete(note);
    const client = this.host.client();
    if (client) this.host.play(client, Uint8Array.of(0x80 | channel, note & 0x7f, 0));
    for (const l of this.playedListeners) l(note, false);
  }

  /** A note the plugin has played for the host's track; null when the host ends them all. */
  trackPlayed(note: number | null, on: boolean): void {
    const notes = note === null ? [...this.trackNotes] : [note];
    for (const n of notes) {
      if (on) this.trackNotes.add(n);
      else this.trackNotes.delete(n);
      for (const l of this.playedListeners) l(n, on);
    }
  }

  /** Lets go of every held key while the synth it sounds on can still be told. */
  release(): void {
    for (const note of [...this.held.keys()]) this.noteOff(note);
  }

  /** Pitch bend on the synth's channel, -1 to 1. */
  pitchBend(amount: number): void {
    const v = Math.max(0, Math.min(16383, Math.round(8192 + amount * 8192)));
    const client = this.host.client();
    if (client) this.host.play(client, Uint8Array.of(0xe0 | this.host.channel(), v & 0x7f, v >> 7));
  }
}
