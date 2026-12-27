// Geometry of the draggable envelope. The synth's stage times are not calibrated, so the horizontal
// axis is the setting itself: each stage's longest time fills its own share of the width.

import { U12_MAX } from '../../protocol/sysex';

export interface Envelope {
  a: number;
  d: number;
  s: number;
  r: number;
}
export interface Point {
  x: number;
  y: number;
}
export type Handle = 'attack' | 'decay' | 'release';

/** Share of the width for each of attack, decay and release; the rest always shows as held. */
const STAGE = 0.3;

export function envelopePoints(e: Envelope, w: number, h: number): Record<'start' | 'peak' | 'sustain' | 'hold' | 'end', Point> {
  const stage = (v: number) => (v / U12_MAX) * STAGE * w;
  const level = h - (e.s / U12_MAX) * h;
  const peak = stage(e.a);
  const hold = w - STAGE * w;
  return {
    start: { x: 0, y: h },
    peak: { x: peak, y: 0 },
    sustain: { x: peak + stage(e.d), y: level },
    hold: { x: hold, y: level },
    end: { x: hold + stage(e.r), y: h },
  };
}

/** An envelope under the pointer. Its values run past the ends, so an overshooting drag can come back. */
export type Grabbed = Envelope & { readonly grabbed: true };
export const grab = (e: Envelope): Grabbed => ({ ...e, grabbed: true });

const settle = (v: number) => Math.max(0, Math.min(U12_MAX, Math.round(v)));
export const readEnvelope = (e: Grabbed): Envelope => ({ a: settle(e.a), d: settle(e.d), s: settle(e.s), r: settle(e.r) });

/** Moves a handle by (dx, dy) pixels on a w by h drawing. The decay handle also sets sustain. */
export function moveEnvelope(e: Grabbed, handle: Handle, dx: number, dy: number, w: number, h: number, fine: boolean): Grabbed {
  const scale = fine ? 0.1 : 1;
  const time = (dx / (STAGE * w)) * U12_MAX * scale;
  if (handle === 'attack') return { ...e, a: e.a + time };
  if (handle === 'release') return { ...e, r: e.r + time };
  return { ...e, d: e.d + time, s: e.s - (dy / h) * U12_MAX * scale };
}

/** The stages a move has altered, which are the only ones to set: another finger may hold a fader. */
export function changedStages(before: Grabbed, after: Grabbed): Partial<Envelope> {
  const was = readEnvelope(before);
  const now = readEnvelope(after);
  return Object.fromEntries((['a', 'd', 's', 'r'] as const).filter((k) => was[k] !== now[k]).map((k) => [k, now[k]]));
}

/** Control point that bends a falling segment: fast at first, then easing into its end. */
export function bendPoint(from: Point, to: Point): Point {
  return { x: from.x + (to.x - from.x) * 0.25, y: from.y + (to.y - from.y) * 0.85 };
}
