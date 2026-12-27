<script lang="ts">
  import { val } from '../patchValues.svelte';
  import { bendPoint, changedStages, envelopePoints, grab, type Grabbed, type Handle, moveEnvelope, type Point } from './envelope';
  import EnvMotion from './motion/EnvMotion.svelte';
  import { newGesture } from './history';
  import { session } from './session.svelte';

  // The envelope as a curve with three handles. The faders beside it do the same from the keyboard.
  interface Props {
    n: 1 | 2;
  }
  let { n }: Props = $props();

  let w = $state(200);
  let h = $state(100);
  const PAD = 9;
  const iw = $derived(Math.max(1, w - 2 * PAD));
  const ih = $derived(Math.max(1, h - 2 * PAD));
  const env = $derived({ a: val(`env${n}Attack`), d: val(`env${n}Decay`), s: val(`env${n}Sustain`), r: val(`env${n}Release`) });
  const p = $derived(envelopePoints(env, iw, ih));
  const at = (q: Point) => `${q.x} ${q.y}`;
  const line = $derived(`M${at(p.start)} L${at(p.peak)} Q${at(bendPoint(p.peak, p.sustain))} ${at(p.sustain)} L${at(p.hold)} Q${at(bendPoint(p.hold, p.end))} ${at(p.end)}`);
  const HANDLES = $derived<{ id: Handle; at: Point; name: string }[]>([
    { id: 'attack', at: p.peak, name: 'Attack' },
    { id: 'decay', at: p.sustain, name: 'Decay and sustain' },
    { id: 'release', at: p.end, name: 'Release' },
  ]);

  /** Attack and decay handles closer than this are one target; the direction of the drag tells them apart. */
  const TOUCHING = 8;
  let held = $state<Handle | null>(null);
  let undecided = false;
  let pulled: Grabbed;
  let last: Point = { x: 0, y: 0 };
  let drag = 0;
  let finger = 0;

  function down(e: PointerEvent) {
    if (e.button !== 0 || held) return;
    finger = e.pointerId;
    const box = (e.currentTarget as SVGElement).getBoundingClientRect();
    const x = e.clientX - box.left - PAD;
    const y = e.clientY - box.top - PAD;
    const near = HANDLES.map((k) => ({ k, far: Math.hypot(k.at.x - x, k.at.y - y) })).sort((m, k) => m.far - k.far)[0];
    held = near.k.id;
    undecided = held !== 'release' && Math.hypot(p.peak.x - p.sustain.x, p.peak.y - p.sustain.y) < TOUCHING;
    (e.currentTarget as SVGElement).setPointerCapture(e.pointerId);
    last = { x: e.clientX, y: e.clientY };
    pulled = grab(env);
    drag = newGesture();
  }

  function move(e: PointerEvent) {
    if (!held || e.pointerId !== finger) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    if (!dx && !dy) return;
    if (undecided) held = Math.abs(dx) > Math.abs(dy) ? 'attack' : 'decay';
    undecided = false;
    const before = pulled;
    pulled = moveEnvelope(before, held, dx, dy, iw, ih, session.isFine(e));
    last = { x: e.clientX, y: e.clientY };
    const stages = { a: 'Attack', d: 'Decay', s: 'Sustain', r: 'Release' } as const;
    const set = Object.entries(changedStages(before, pulled)).map(([k, v]) => [`env${n}${stages[k as keyof typeof stages]}`, v]);
    session.editAll(Object.fromEntries(set), `env${n} ${held}`, drag);
  }

  function up(e: PointerEvent) {
    if (e.pointerId === finger) held = null;
  }
</script>

<div class="mv-graph mv-graph-env" bind:clientWidth={w} bind:clientHeight={h}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg class={['mv-graph-plot', { 'is-dragging': held }]} aria-hidden="true" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <g transform="translate({PAD} {PAD})">
      <path class="mv-graph-grid" d="M0 {ih} H{iw} M{iw * 0.7} 0 V{ih}" />
      <defs><linearGradient id="mv-fill-env{n}" x2="0" y2="1"><stop class="mv-fill-top" offset="0" /><stop class="mv-fill-end" offset="1" /></linearGradient></defs>
      <path class="mv-graph-scale" d={[0.25, 0.5, 0.75].map((q) => `M0 ${q * ih}H${iw}`).join('')} />
      <path class="mv-graph-area" d="{line} Z" />
      <path class="mv-graph-halo" d={line} /><path class="mv-graph-halo mv-graph-halo-near" d={line} /><path class="mv-graph-halo mv-graph-halo-line" d={line} />
      <path class="mv-graph-line" d={line} />
      {#each HANDLES as k (k.id)}
        <circle class={['mv-graph-handle', { 'is-held': held === k.id }]} cx={k.at.x} cy={k.at.y} r="5.5" data-handle={k.id}><title>{k.name}</title></circle>
      {/each}
    </g>
  </svg>
  <EnvMotion {env} points={p} {w} {h} pad={PAD} />
</div>
