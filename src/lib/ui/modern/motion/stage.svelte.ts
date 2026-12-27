// The one frame loop behind every moving drawing. It runs while a note sounds, and for a moment after an LFO has
// been changed; then it stops, as it does with the page out of sight. With reduced motion it never starts.

import { untrack } from 'svelte';
import { app } from '../../../state.svelte';
import { val } from '../../patchValues.svelte';
import type { Envelope } from '../envelope';
import { CYCLES_AROUND, holdSeconds, lfoDepth, lfoHz, releaseSeconds, syncedHz, type Voice, Voices } from './motion';

export type Pair = 1 | 2;

/**
 * Screens faster than this are drawn at this rate. Every frame drawn repaints the page under the canvases,
 * and without a graphics card, as in a plugin window on Linux, that is the main cost of the motion.
 */
const TOP_FPS = 30;
const FRAME_MS = 1000 / TOP_FPS;
/** A frame this much ahead of its time is on time: screens do not tick evenly. */
const EARLY_MS = 3;
/** A longer gap was a pause, not a frame. */
const LONGEST_STEP_S = 0.1;
/** How long an LFO is shown running after a change to it. */
export const SHOW_LFO_MS = 4000;

export const envelope = (n: Pair): Envelope => ({ a: val(`env${n}Attack`), d: val(`env${n}Decay`), s: val(`env${n}Sustain`), r: val(`env${n}Release`) });

export interface Frame {
  /** Seconds */
  now: number;
  voices: readonly Voice[];
  /** Nothing moves: draw the resting picture. */
  still: boolean;
}

class Stage {
  private painters = new Set<(f: Frame) => void>();
  private voices = new Voices();
  private request = 0;
  private last = 0;
  /** When the next frame is to be drawn. It moves on by whole frames, so a screen's odd rate evens out. */
  private due = 0;
  private awakeUntil = 0;
  private client = app.client;
  private cycles: Record<Pair, number> = { 1: 0, 2: 0 };
  private calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor() {
    app.onPlayedNote((note, on) => {
      // With the arpeggiator on, a held key is not a note: those come back from the synth one by one.
      // Letting go always counts, for a key pressed before the arpeggiator was turned on.
      if (!on || !val('arpEnable')) this.note(note, on);
    });
    app.onSynthNote((note, on) => this.note(note, on));
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    this.calm.addEventListener('change', () => (this.calm.matches ? this.stop() : this.start()));
  }

  /** Draws with `paint` on every frame, and once more at rest. The returned function ends that. */
  add(paint: (f: Frame) => void): () => void {
    this.painters.add(paint);
    // What a paint reads must not make the effect that adds it run again.
    untrack(() => {
      this.start();
      paint(this.frame(performance.now() / 1000, !this.request));
    });
    return () => this.painters.delete(paint);
  }

  /**
   * A watcher for one drawing of an LFO, to be called after every edit: it shows the LFO running
   * when the LFO's own settings or the synth differ from the last call.
   */
  lfoWatch(n: Pair): () => void {
    let seen = '';
    let synth: unknown;
    return () => {
      const settings = ['Wave', 'Rate', 'Sync', 'Mode'].map((id) => val(`lfo${n}${id}`)).join();
      const client = app.client;
      if (settings === seen && client === synth) return;
      [seen, synth] = [settings, client];
      untrack(() => this.wake(SHOW_LFO_MS));
    };
  }

  wake(ms: number): void {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + ms);
    this.start();
  }

  /** Notes belong to the synth they sounded on. */
  private follow(): void {
    if (this.client === app.client) return;
    this.client = app.client;
    this.voices.clear();
  }

  private note(note: number, on: boolean): void {
    this.follow();
    const at = performance.now() / 1000;
    if (on) this.voices.press(note, at, val('voiceMode'));
    else this.voices.lift(note, at, val('voiceMode'));
    this.start();
  }

  /** Cycles since the LFO's drawing last began. */
  lfoCycles(n: Pair): number {
    return this.cycles[n];
  }

  /** Cycles a second; 0 while it stands still. */
  lfoSpeed(n: Pair): number {
    // LFO 2 in Plus mode stands still unless it is synced.
    if (n === 2 && val('lfo2Mode') === 1 && val('lfo2Sync') === 0) return 0;
    return syncedHz(n, val(`lfo${n}Sync`), app.bpm) ?? lfoHz(val(`lfo${n}Rate`));
  }

  /** Share of the LFO's depth that its delay lets through. */
  depth(n: Pair, now: number): number {
    return this.voices.list.length ? lfoDepth(val(`lfo${n}Delay`), now - this.voices.since) : 1;
  }

  private frame(now: number, still: boolean): Frame {
    return { now, voices: this.voices.list, still };
  }

  private get busy(): boolean {
    this.follow();
    return app.client !== null && this.painters.size > 0 && (this.voices.list.length > 0 || performance.now() < this.awakeUntil);
  }

  private start(): void {
    if (this.request || document.hidden || this.calm.matches || !this.busy) return;
    this.last = performance.now();
    this.due = this.last + FRAME_MS;
    this.request = requestAnimationFrame(this.tick);
  }

  private stop(): void {
    cancelAnimationFrame(this.request);
    this.request = 0;
    this.follow();
    const f = this.frame(performance.now() / 1000, true);
    for (const paint of this.painters) paint(f);
  }

  private tick = (at: number): void => {
    this.request = requestAnimationFrame(this.tick);
    if (at < this.due - EARLY_MS) return;
    this.due = Math.max(this.due + FRAME_MS, at);
    const step = Math.min(LONGEST_STEP_S, (at - this.last) / 1000);
    this.last = at;
    for (const n of [1, 2] as const) this.cycles[n] = (this.cycles[n] + step * this.lfoSpeed(n)) % CYCLES_AROUND;
    const now = performance.now() / 1000;
    const [a, b] = [envelope(1), envelope(2)];
    this.voices.prune(now, Math.max(releaseSeconds(a), releaseSeconds(b)), Math.max(holdSeconds(a), holdSeconds(b)));
    if (!this.busy) return this.stop();
    const f = this.frame(now, false);
    for (const paint of this.painters) paint(f);
  };
}
export const stage = new Stage();
