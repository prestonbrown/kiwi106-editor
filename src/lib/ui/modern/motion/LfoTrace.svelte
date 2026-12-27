<script lang="ts">
  import { val } from '../../patchValues.svelte';
  import { fit, lightSprite, stamp } from './canvas';
  import { lfoLevel, RANDOM_CYCLES } from './motion';
  import { type Pair, stage } from './stage.svelte';

  // The LFO's wave, with a light running along it at the LFO's speed.
  interface Props {
    n: Pair;
  }
  let { n }: Props = $props();

  const RANDOM = 5;
  const PAD = 4;
  const GLOW = 9;
  const POINT = 2.5;
  const REST_ALPHA = 0.5;
  /** The lit stretch behind the point, in seconds. */
  const TAIL_S = 0.12;
  const TAIL_STEPS = 10;
  /** From SLOW to FAST, in cycles a second, the running light gives way to the whole wave lit: any faster and it only flickers. */
  const SLOW = 4;
  const FAST = 8;

  const wave = $derived(val(`lfo${n}Wave`));
  const shown = $derived(wave === RANDOM ? RANDOM_CYCLES : 2);
  let w = $state(0);
  let h = $state(0);
  let canvas: HTMLCanvasElement;

  const watch = $derived(stage.lfoWatch(n));
  $effect(() => watch());

  $effect(() => {
    if (!w || !h) return;
    const c = fit(canvas, w, h);
    const sprite = lightSprite(c);
    const steps = Math.ceil(w);
    const y = (cycles: number) => h / 2 - lfoLevel(wave, cycles) * (h / 2 - PAD);
    const whole = new Path2D();
    for (let i = 0; i <= steps; i++) whole.lineTo((i / steps) * w, y((i / steps) * shown * 0.9999));
    return stage.add((f) => {
      c.clearRect(0, 0, w, h);
      c.lineWidth = 1.5;
      c.globalAlpha = REST_ALPHA;
      c.stroke(whole);
      c.globalAlpha = 1;
      if (f.still) return;
      const at = stage.lfoCycles(n) % shown;
      const depth = 0.4 + 0.6 * stage.depth(n, f.now);
      const speed = stage.lfoSpeed(n);
      const running = Math.max(0, Math.min(1, (FAST - speed) / (FAST - SLOW)));
      c.lineWidth = 2.5;
      if (running < 1) {
        c.globalAlpha = depth * (1 - running);
        c.stroke(whole);
      }
      if (!running) {
        c.globalAlpha = 1;
        return;
      }
      const tail = Math.min(shown, speed * TAIL_S);
      // Square ends: round ones would overlap into beads.
      c.lineCap = 'butt';
      const each = tail / TAIL_STEPS;
      for (let i = 0; i < TAIL_STEPS && each > 0; i++) {
        c.globalAlpha = running * depth * (1 - i / TAIL_STEPS);
        c.beginPath();
        // Follows the wave a pixel or so at a time, and starts anew where it wraps around the edge.
        const parts = Math.max(1, Math.ceil(((each / shown) * w) / 2));
        let drawn = false;
        for (let k = 0; k <= parts; k++) {
          const q = at - (i + k / parts) * each;
          const inside = ((q % shown) + shown) % shown;
          const x = (inside / shown) * w;
          if (drawn && q < 0 && q + each / parts >= 0) drawn = false;
          if (drawn) c.lineTo(x, y(inside));
          else c.moveTo(x, y(inside));
          drawn = true;
        }
        c.stroke();
      }
      const x = (at / shown) * w;
      stamp(c, sprite, x, y(at), GLOW, 0.9 * running * depth);
      c.globalAlpha = running * depth;
      c.beginPath();
      c.arc(x, y(at), POINT, 0, 2 * Math.PI);
      c.fill();
      c.globalAlpha = 1;
    });
  });
</script>

<div class="mv-trace" bind:clientWidth={w} bind:clientHeight={h} aria-hidden="true"><canvas class="mv-motion" bind:this={canvas}></canvas></div>
