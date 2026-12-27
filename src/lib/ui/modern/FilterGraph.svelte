<script lang="ts">
  import { max, val } from '../patchValues.svelte';
  import { filterCurve } from './filterCurve';
  import { dragBy } from '../steps';
  import { newGesture } from './history';
  import { session } from './session.svelte';

  // The filter's shape. Drag sideways for cutoff, up for resonance.
  let w = $state(200);
  let h = $state(60);

  const cutoff = $derived(val('vcfCutoff') / max('vcfCutoff'));
  const resonance = $derived(val('vcfResonance') / max('vcfResonance'));
  const curve = $derived(filterCurve(cutoff, resonance, w, h));
  const line = $derived(`M${curve.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' L')}`);
  const top = $derived(curve.reduce((a, q) => (q.y < a.y ? q : a)));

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
    <defs>
      <linearGradient id="mv-fill-filter" x2="0" y2="1"><stop class="mv-fill-top" offset="0" /><stop class="mv-fill-end" offset="1" /></linearGradient>
      <radialGradient id="mv-bloom-filter"><stop class="mv-bloom-core" offset="0" /><stop class="mv-bloom-mid" offset="0.45" /><stop class="mv-bloom-edge" offset="1" /></radialGradient>
    </defs>
    <path class="mv-graph-scale" d={[0.2, 0.4, 0.6, 0.8].map((q) => `M${q * w} 0V${h}M0 ${q * h}H${w}`).join('')} />
    <circle class="mv-graph-bloom" cx={top.x} cy={top.y} r={h * 0.7} opacity={resonance} />
    <path class="mv-graph-area" d="{line} L{w} {h} L0 {h} Z" />
    <path class="mv-graph-halo" d={line} /><path class="mv-graph-halo mv-graph-halo-near" d={line} /><path class="mv-graph-halo mv-graph-halo-line" d={line} />
    <path class="mv-graph-line" d={line} />
    <path class="mv-graph-mark" d="M{cutoff * w} 0 V{h}" />
  </svg>
</div>
