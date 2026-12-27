<script lang="ts">
  import { max, val } from '../patchValues.svelte';
  import { resonantLowPass } from './filterCurve';
  import { dragBy } from '../steps';
  import { newGesture } from './history';
  import { session } from './session.svelte';

  // The filter's shape. Drag sideways for cutoff, up for resonance.
  let w = $state(200);
  let h = $state(60);
  /** Octaves across the drawing, and its level range in dB. Drawing choices, not measurements. */
  const OCTAVES = 10;
  const TOP_DB = 24;
  const FLOOR_DB = -36;
  const POINTS = 96;

  const cutoff = $derived(val('vcfCutoff') / max('vcfCutoff'));
  const resonance = $derived(val('vcfResonance') / max('vcfResonance'));
  const line = $derived.by(() => {
    const ys = Array.from({ length: POINTS + 1 }, (_, i) => {
      const db = resonantLowPass(2 ** ((i / POINTS - cutoff) * OCTAVES), resonance);
      const y = ((TOP_DB - Math.max(FLOOR_DB, Math.min(TOP_DB, db))) / (TOP_DB - FLOOR_DB)) * h;
      return `${((i / POINTS) * w).toFixed(1)} ${y.toFixed(1)}`;
    });
    return `M${ys.join(' L')}`;
  });

  let dragging = $state(false);
  let drag = 0;
  let finger = 0;
  let last = { x: 0, y: 0 };
  let pulled = { c: 0, r: 0 };

  function down(e: PointerEvent) {
    if (e.button !== 0 || dragging) return;
    finger = e.pointerId;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    dragging = true;
    drag = newGesture();
    last = { x: e.clientX, y: e.clientY };
    pulled = { c: val('vcfCutoff'), r: val('vcfResonance') };
  }

  function move(e: PointerEvent) {
    if (!dragging || e.pointerId !== finger) return;
    const before = pulled;
    pulled = {
      c: dragBy(pulled.c, e.clientX - last.x, w, max('vcfCutoff'), session.isFine(e)),
      r: dragBy(pulled.r, last.y - e.clientY, h, max('vcfResonance'), session.isFine(e)),
    };
    last = { x: e.clientX, y: e.clientY };
    // Only what this move altered: another finger may hold a fader.
    const values: Record<string, number> = {};
    if (pulled.c !== before.c) values.vcfCutoff = pulled.c;
    if (pulled.r !== before.r) values.vcfResonance = pulled.r;
    session.editAll(values, 'filter graph', drag);
  }

  function up(e: PointerEvent) {
    if (e.pointerId === finger) dragging = false;
  }
</script>

<div class="mv-graph mv-graph-filter" title="Drag: sideways for cutoff, up for resonance" bind:clientWidth={w} bind:clientHeight={h}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg class={['mv-graph-plot', { 'is-dragging': dragging }]} aria-hidden="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <path class="mv-graph-area" d="{line} L{w} {h} L0 {h} Z" />
    <path class="mv-graph-line" d={line} />
    <path class="mv-graph-mark" d="M{cutoff * w} 0 V{h}" />
  </svg>
</div>
