<script lang="ts">
  import type { Envelope, envelopePoints } from '../envelope';
  import { fit, inked, lightSprite, stamp } from './canvas';
  import { type HeldStage, type Place, placeOf, Progress, type Voice } from './motion';
  import { stage } from './stage.svelte';

  // A point that travels along the envelope for the newest note, with a short tail.
  interface Props {
    env: Envelope;
    points: ReturnType<typeof envelopePoints>;
    w: number;
    h: number;
    pad: number;
  }
  let { env, points: p, w, h, pad }: Props = $props();

  /** The tail is where the note was at even steps back in time. */
  const TAIL_STEPS = 8;
  const TAIL_S = 0.16;
  const POINT = 3.5;
  const GLOW = 16;

  let canvas: HTMLCanvasElement;
  const progress = new Progress();

  function spot(q: Place): { x: number; y: number } {
    const from = { attack: p.start, decay: p.peak, hold: p.sustain, release: p.hold }[q.stage];
    const to = { attack: p.peak, decay: p.sustain, hold: p.hold, release: p.end }[q.stage];
    return { x: pad + from.x + (to.x - from.x) * q.along, y: pad + (1 - q.level) * (h - 2 * pad) };
  }

  /** Where the point is and, after it, where it was; empty when there is no point. */
  function trail(v: Voice, now: number): { x: number; y: number }[] {
    const least: HeldStage = progress.least(env, v, now);
    const place = placeOf(env, v, now, least);
    if (!place) return [];
    const spots = [spot(place)];
    for (let i = 1; i <= TAIL_STEPS; i++) {
      const before = placeOf(env, v, now - (i / TAIL_STEPS) * TAIL_S, least);
      // Letting go jumps to the release; the tail does not cross the jump.
      if (!before || (before.stage === 'release') !== (place.stage === 'release')) break;
      spots.push(spot(before));
    }
    return spots;
  }

  function draw(c: CanvasRenderingContext2D, sprite: HTMLCanvasElement, [at, ...tail]: { x: number; y: number }[]) {
    let next = at;
    c.lineCap = 'butt';
    tail.forEach((q, i) => {
      c.globalAlpha = 1 - (i + 1) / (TAIL_STEPS + 1);
      c.lineWidth = 2 + 3 * (1 - (i + 1) / TAIL_STEPS);
      c.beginPath();
      c.moveTo(next.x, next.y);
      c.lineTo(q.x, q.y);
      c.stroke();
      next = q;
    });
    stamp(c, sprite, at.x, at.y, GLOW, 0.9);
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(at.x, at.y, POINT, 0, 2 * Math.PI);
    c.fill();
  }

  $effect(() => {
    if (!w || !h) return;
    const c = fit(canvas, w, h);
    const sprite = lightSprite(c);
    // The painter reads the envelope as it is at each frame, so an edit does not rebuild the canvas.
    const ink = inked(c);
    let shown = '';
    return stage.add((f) => {
      const newest = f.voices.at(-1);
      const spots = f.still || !newest ? [] : trail(newest, f.now);
      // A point that has not moved a quarter of a pixel is left as it is.
      const next = spots.map((q) => `${Math.round(4 * q.x)},${Math.round(4 * q.y)}`).join(' ');
      if (next === shown) return;
      shown = next;
      ink.wipe();
      if (!spots.length) return;
      ink.cover(spots, GLOW);
      draw(c, sprite, spots);
    });
  });
</script>

<canvas class="mv-motion" bind:this={canvas} aria-hidden="true"></canvas>
