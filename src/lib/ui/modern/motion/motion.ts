// What the moving drawings show: where each note is in its envelopes, and how fast an LFO runs.
// The synth reports neither, so both follow from the settings and the notes the editor has seen.

import { TICKS_PER_BEAT } from '../../../protocol/timing';
import { U12_MAX } from '../../../protocol/sysex';
import type { Envelope } from '../envelope';

// ---- LFO -----------------------------------------------------------------------------------

/** Rate settings measured on a synth, with their speed in Hz (docs/kiwi-106-field-notes.md). */
const MEASURED_RATES: readonly (readonly [number, number])[] = [
  [1500, 3.6], [1950, 4.69], [2095, 5.09], [2270, 5.56], [2500, 6.2], [3500, 15],
];
const SLOWEST_HZ = 0.1;

/** Speed of a free-running LFO. In proportion below the slowest measured setting; the last slope goes on past the fastest. */
export function lfoHz(rate: number): number {
  const [first] = MEASURED_RATES;
  if (rate <= first[0]) return Math.max(SLOWEST_HZ, (rate / first[0]) * first[1]);
  const i = Math.max(1, MEASURED_RATES.findIndex(([v]) => v >= rate));
  const upper = rate > MEASURED_RATES.at(-1)![0] ? MEASURED_RATES.length - 1 : i;
  const [v0, hz0] = MEASURED_RATES[upper - 1];
  const [v1, hz1] = MEASURED_RATES[upper];
  return hz0 * (hz1 / hz0) ** ((rate - v0) / (v1 - v0));
}

/** Clock ticks in one cycle for each sync choice; 0 runs free. */
const SYNC_TICKS = [0, 192, 144, 96, 72, 48, 36, 24, 18, 16, 12, 8, 6, 4, 3, 2, 1];
const DOTTED_QUARTER = 36;

/** Speed of a synced LFO, or null when it runs free. LFO 2 keeps to a dotted quarter whatever the choice. */
export function syncedHz(lfo: 1 | 2, sync: number, bpm: number): number | null {
  if (!sync) return null;
  return (bpm * TICKS_PER_BEAT) / 60 / (lfo === 2 ? DOTTED_QUARTER : SYNC_TICKS[sync]);
}

/** The random wave's real levels are not known; these stand for them, as on its key. */
const RANDOM_LEVELS = [0.45, -0.7, 0.9, -0.25, 0.3, -1, 0.7, -0.45];
export const RANDOM_CYCLES = RANDOM_LEVELS.length;
/** After this many cycles every drawing of a wave, two, three or eight wide, is back at its start. */
export const CYCLES_AROUND = 3 * RANDOM_CYCLES;

/** Level of an LFO, -1 to 1, at `cycles` since its start; waves in the order of the setting. */
export function lfoLevel(wave: number, cycles: number): number {
  const p = cycles - Math.floor(cycles);
  switch (wave) {
    case 0:
      return Math.sin(2 * Math.PI * p);
    case 1:
      return p < 0.5 ? 4 * p - 1 : 3 - 4 * p;
    case 2:
      return p < 0.5 ? 1 : -1;
    case 3:
      return 2 * p - 1;
    case 4:
      return 1 - 2 * p;
    default:
      return RANDOM_LEVELS[Math.floor(cycles) % RANDOM_CYCLES];
  }
}

// ---- Envelopes -----------------------------------------------------------------------------

// Estimates: the synth's stage times have not been measured across their range.
const LONGEST_ATTACK_S = 3;
const LONGEST_FALL_S = 12;
const LONGEST_DELAY_S = 3;
const SHORTEST_S = 0.01;

const seconds = (v: number, longest: number) => SHORTEST_S + longest * (v / U12_MAX) ** 2;
export const releaseSeconds = (e: Envelope) => seconds(e.r, LONGEST_FALL_S);

/** How far a stage has fallen after `f` of its time, along the bend the drawing gives it. */
export function fallen(f: number): number {
  const t = (Math.sqrt(1 + 8 * f) - 1) / 2;
  return 2 * (1 - t) * t * 0.85 + t * t;
}

/** The stages of a note whose key is down, in the order it goes through them. */
const HELD_STAGES = ['attack', 'decay', 'hold'] as const;
export type HeldStage = (typeof HELD_STAGES)[number];

export interface Place {
  stage: HeldStage | 'release';
  /** Share of the stage's time gone by; a hold has no end, so there it nears 1. */
  along: number;
  /** 0 to 1 */
  level: number;
}

/** Seconds for the point to drift most of the way along a held level. */
const DRIFT_S = 2.5;

const attackSeconds = (e: Envelope) => seconds(e.a, LONGEST_ATTACK_S);
const decaySeconds = (e: Envelope) => seconds(e.d, LONGEST_FALL_S);
/** Seconds from the key going down to the sustain level. */
export const holdSeconds = (e: Envelope) => attackSeconds(e) + decaySeconds(e);

/** Where a note is `t` seconds after its key went down, and no earlier than the stage `least`. */
function heldPlace(e: Envelope, t: number, least: HeldStage): Place {
  const sustain = e.s / U12_MAX;
  const attack = attackSeconds(e);
  if (t < attack && least === 'attack') return { stage: 'attack', along: t / attack, level: t / attack };
  const decay = decaySeconds(e);
  const f = Math.max(0, (t - attack) / decay);
  if (f < 1 && least !== 'hold') return { stage: 'decay', along: f, level: 1 + (sustain - 1) * fallen(f) };
  return { stage: 'hold', along: 1 - Math.exp(-Math.max(0, t - attack - decay) / DRIFT_S), level: sustain };
}

export interface Voice {
  note: number;
  /** Seconds */
  on: number;
  off: number | null;
}

/** Where a voice is in an envelope; null before it starts and once it has died away. */
export function placeOf(e: Envelope, v: Voice, now: number, least: HeldStage = 'attack'): Place | null {
  if (now < v.on) return null;
  if (v.off === null || now < v.off) return heldPlace(e, now - v.on, least);
  const f = (now - v.off) / releaseSeconds(e);
  if (f >= 1) return null;
  return { stage: 'release', along: f, level: heldPlace(e, v.off - v.on, least).level * (1 - fallen(f)) };
}

/** The furthest stage one envelope's newest voice has reached: a longer time dialed in under it does not send it back. */
export class Progress {
  private voice: Voice | null = null;
  private reached = 0;

  /** The stage to draw `v` no earlier than; 'attack' while the settings alone put it as far as it has been. */
  least(e: Envelope, v: Voice, now: number): HeldStage {
    if (v !== this.voice) [this.voice, this.reached] = [v, 0];
    const t = Math.min(now, v.off ?? now) - v.on;
    const stage = HELD_STAGES.indexOf(heldPlace(e, t, 'attack').stage as HeldStage);
    if (stage >= this.reached) {
      this.reached = stage;
      return 'attack';
    }
    return HELD_STAGES[this.reached];
  }
}

/** Share of an LFO's depth reached `t` seconds after the first key: none for the delay, then a rise. */
export function lfoDepth(delay: number, t: number): number {
  if (!delay) return 1;
  const wait = LONGEST_DELAY_S * (delay / U12_MAX) ** 2;
  return Math.max(0, Math.min(1, (t - wait) / (SHORTEST_S + wait / 2)));
}

// ---- Notes ---------------------------------------------------------------------------------

const VOICES = 6;
/** After this long at the sustain level the picture stands still, and a note-off that was lost would leave it up for good. */
export const HELD_LIMIT_S = 30;
const FIRST_SINGLE_MODE = 2;
const isLegato = (mode: number) => mode === 2 || mode === 4;

/** The notes sounding, oldest first. Unison and mono play one at a time. */
export class Voices {
  list: Voice[] = [];
  /** When the first of the keys now down was pressed, for the LFO delay. */
  since = 0;
  private down: number[] = [];

  press(note: number, at: number, mode: number): void {
    if (!this.down.length) this.since = at;
    const slurred = isLegato(mode) && this.down.length > 0;
    this.down = [...this.down.filter((n) => n !== note), note];
    const last = this.list.at(-1);
    if (mode < FIRST_SINGLE_MODE) this.list = [...this.list.filter((v) => v.note !== note), { note, on: at, off: null }].slice(-VOICES);
    else if (slurred && last && last.off === null) last.note = note;
    else this.list = [{ note, on: at, off: null }];
  }

  lift(note: number, at: number, mode: number): void {
    this.down = this.down.filter((n) => n !== note);
    const single = mode >= FIRST_SINGLE_MODE;
    // With no key down every voice ends, whatever mode it was started in.
    if (!this.down.length) {
      for (const v of this.list) v.off ??= at;
      if (single) this.list = this.list.slice(-1);
    } else if (single) {
      const last = this.list.at(-1);
      if (last && last.off === null) last.note = this.down.at(-1)!;
    } else for (const v of this.list) if (v.note === note && v.off === null) v.off = at;
  }

  /**
   * Drops the voices that have died away after `release` seconds, and those held past the limit,
   * counted from when they reach the sustain level, `hold` seconds in.
   */
  prune(now: number, release: number, hold: number): void {
    const gone = (v: Voice) => (v.off === null ? now - v.on > hold + HELD_LIMIT_S : now - v.off > release);
    if (!this.list.some(gone)) return;
    const lost = this.list.filter((v) => v.off === null && gone(v)).map((v) => v.note);
    this.down = this.down.filter((n) => !lost.includes(n));
    this.list = this.list.filter((v) => !gone(v));
  }

  clear(): void {
    this.list = [];
    this.down = [];
  }
}
