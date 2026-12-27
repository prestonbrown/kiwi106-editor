// Which step the synth is on, worked out from the notes it sends as it plays. Rests and ties send nothing, so
// between notes the place is reckoned from the step length.

import type { SeqStep } from '../protocol/sequence';

/** Notes of one chord reach the computer this close together. */
const CHORD_MS = 40;
/** After this many notes any place that still fits will do: the sequence repeats itself. */
const ENOUGH_NOTES = 12;

/** This many notes that do not fit, and the place is wrong. */
const LOST_AFTER = 4;

interface Place {
  step: number;
  /** When the step began. */
  at: number;
}

const starts = (s: SeqStep, note: number) => s.notes.some((n, v) => n === note && !s.ties[v]);
const attacks = (s: SeqStep) => s.notes.some((n, v) => n > 0 && !s.ties[v]);

export class Playhead {
  private place: Place | null = null;
  /** Steps the last note could be from, until one is left. */
  private candidates: number[] | null = null;
  private heardCount = 0;
  /** Notes in a row that fit nowhere near the place. */
  private misses = 0;

  constructor(
    private readonly steps: () => readonly SeqStep[],
    private readonly length: (step: number) => number,
  ) {}

  /** The sequence is about to play from its first step. */
  start(): void {
    this.reset();
    const first = this.steps().findIndex(attacks);
    if (first >= 0) this.candidates = [first];
  }

  reset(): void {
    this.place = this.candidates = null;
    this.heardCount = 0;
    this.misses = 0;
  }

  heard(note: number, at: number): void {
    const steps = this.steps();
    const p = this.place;
    if (p) {
      if (at - p.at < Math.min(CHORD_MS, this.length(p.step) / 2) && steps[p.step] && starts(steps[p.step], note)) return;
      const step = this.nearest(p, note, at);
      if (step !== null) {
        this.place = { step, at };
        this.misses = 0;
        return;
      }
      // A key played over the sequence says nothing about the place.
      if (++this.misses < LOST_AFTER) return;
      this.reset();
    }
    this.search(note, at);
  }

  /** The step with this note whose expected time is closest, within half a step. */
  private nearest(from: Place, note: number, at: number): number | null {
    const steps = this.steps();
    let time = from.at;
    let step = from.step;
    let best: number | null = null;
    let off = Infinity;
    for (let i = 0; i < steps.length * 2; i++) {
      const d = Math.abs(time - at);
      if (d < off && d < this.length(step) / 2 && steps[step] && starts(steps[step], note)) [best, off] = [step, d];
      if (time > at + this.length(step)) break;
      time += this.length(step);
      step = (step + 1) % steps.length;
    }
    return best;
  }

  private search(note: number, at: number): void {
    const steps = this.steps();
    const all = steps.flatMap((s, i) => (starts(s, note) ? [i] : []));
    const following = this.candidates?.map((c) => (this.heardCount ? this.nextAttack(c) : c)).filter((c) => steps[c] && starts(steps[c], note));
    this.candidates = following?.length ? following : all;
    this.heardCount = following?.length ? this.heardCount + 1 : 1;
    if (this.candidates.length === 1 || (this.candidates.length && this.heardCount >= ENOUGH_NOTES)) {
      this.place = { step: this.candidates[0], at };
      this.candidates = null;
    }
  }

  private nextAttack(step: number): number {
    const steps = this.steps();
    for (let i = 1; i <= steps.length; i++) if (attacks(steps[(step + i) % steps.length])) return (step + i) % steps.length;
    return step;
  }

  /** The step at `now` and when it began, or null when the place is not known or the synth has gone quiet. */
  at(now: number): Place | null {
    if (!this.place) return null;
    const steps = this.steps();
    let { step, at } = this.place;
    for (let i = 0; i <= steps.length; i++) {
      const next = at + this.length(step);
      if (now < next) return { step, at };
      at = next;
      step = (step + 1) % steps.length;
    }
    return null;
  }
}
