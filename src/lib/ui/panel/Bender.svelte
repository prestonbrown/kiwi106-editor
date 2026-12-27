<script lang="ts">
  import { layout } from '../layout.svelte';

  // The Juno's sideways bender lever. It springs back to center when released.
  interface Props {
    /** -1 (full left) to 1 (full right). */
    onbend: (amount: number) => void;
  }
  let { onbend }: Props = $props();
  let amount = $state(0);
  let dragging = false;

  function put(v: number) {
    if (v === amount) return;
    amount = v;
    onbend(v);
  }

  function follow(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    put(Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.6)));
  }

  function release() {
    dragging = false;
    put(0);
  }
</script>

<svelte:window onblur={release} />

<div
  class="bender"
  role="slider"
  tabindex="-1"
  aria-label="Pitch bender"
  aria-valuemin={-1}
  aria-valuemax={1}
  aria-valuenow={amount}
  title="Pitch bender"
  onpointerdown={(e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging = true;
    follow(e);
  }}
  onpointermove={(e) => dragging && follow(e)}
  onpointerup={release}
  onpointercancel={release}
>
  {#if layout.jupiter}
    {@render glass()}
  {:else}
    <span class="bender-lever" style:left="calc(50% + {amount * 34}%)"></span>
  {/if}
</div>

<!-- The overlay's bender: a translucent wheel section seen edge on, with a raised round grip. -->
{#snippet glass()}
  <!-- The ridges roll with the grip, which travels 34% of the width each way. -->
  {const travel = $derived(amount * 29.2)}
  <svg class="bender-glass" viewBox="0 0 86 30" aria-hidden="true">
    <defs>
      <linearGradient id="bender-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class="bender-stop-mid" />
        <stop offset="0.18" class="bender-stop-hi" />
        <stop offset="0.45" class="bender-stop-mid" />
        <stop offset="0.76" class="bender-stop-deep" />
        <stop offset="1" class="bender-stop-hi" />
      </linearGradient>
      <linearGradient id="bender-ends" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" class="bender-stop-shade" stop-opacity="0.85" />
        <stop offset="0.28" class="bender-stop-shade" stop-opacity="0" />
        <stop offset="0.72" class="bender-stop-shade" stop-opacity="0" />
        <stop offset="1" class="bender-stop-shade" stop-opacity="0.9" />
      </linearGradient>
      <radialGradient id="bender-glow">
        <stop offset="0" class="bender-stop-shine" stop-opacity="0.5" />
        <stop offset="1" class="bender-stop-hi" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="bender-grip" cx="0.42" cy="0.34" r="0.7">
        <stop offset="0" class="bender-stop-hi" />
        <stop offset="0.3" class="bender-stop-hi" />
        <stop offset="0.72" class="bender-stop-mid" />
        <stop offset="1" class="bender-stop-deep" />
      </radialGradient>
      <clipPath id="bender-clip">
        <path d="M2 14 Q43 6.5 84 14 V24 Q43 28.5 2 24 Z" />
      </clipPath>
    </defs>

    <path d="M2 14 Q43 6.5 84 14 V24 Q43 28.5 2 24 Z" fill="url(#bender-body)" />
    <g clip-path="url(#bender-clip)">
      <ellipse cx={43 + travel} cy="21" rx="24" ry="10" fill="url(#bender-glow)" />
      <g class="bender-ridges" transform="translate({travel * 0.35} 0)">
        <path d="M-20 16.5 Q43 9 106 16.5" stroke-width="1.1" opacity="0.45" />
        <path d="M-20 20 Q43 14.5 106 20" stroke-width="0.7" opacity="0.3" />
        <path d="M-20 23 Q43 19 106 23" stroke-width="0.9" opacity="0.2" />
      </g>
      <path d="M2 24 Q43 28.5 84 24" class="bender-rim" />
      <!-- Two molded ribs run out from the grip and catch the light. -->
      <g transform="translate({travel} 0)">
        <path d="M46 13.2 Q66 12.6 92 15.6" class="bender-rib" />
        <path d="M45 18 Q65 17.6 92 20" class="bender-rib" />
        <!-- The grip's root flares into the wheel, so the two read as one molding. -->
        <path d="M31 21.5 Q38 20 38 15 L48 15 Q48.5 20 58 21.2 Q44 25 31 21.5 Z" class="bender-root" />
      </g>
      <rect y="5" width="86" height="25" fill="url(#bender-ends)" />
    </g>
    <path d="M3 14 Q43 6.8 83 14" class="bender-edge" />

    <!-- The grip is a flat-faced tab: lit along its top edge, with the wheel showing through it. -->
    <g transform="translate({travel} 0)">
      <path d="M36.4 20.6 Q34.8 9.2 41.6 8 Q48.8 7.4 49.4 13.6 Q49.7 18 53.5 20.4 Q45 23.4 36.4 20.6 Z" fill="url(#bender-grip)" fill-opacity="0.9" />
      <path d="M37 13.4 Q37.6 9.2 41.8 8.7 Q46.6 8.4 48 11.4" class="bender-grip-edge" />
      <path d="M41.4 11.4 Q40.4 15 41.6 19" class="bender-grip-fold" />
      <path d="M44.6 11 Q44 15 45.6 19.4" class="bender-grip-fold" />
    </g>
  </svg>
{/snippet}

<style>
  .bender {
    position: relative;
    width: 86px;
    height: 20px;
    border-radius: 2px;
    cursor: ew-resize;
    touch-action: none;
    background: linear-gradient(180deg, #050506, #1f1f21 55%, #0b0b0c);
    box-shadow:
      inset 0 2px 4px #000,
      0 1px 0 rgb(255 255 255 / 0.2);
  }

  .bender::before {
    content: '';
    position: absolute;
    inset: 6px 3px 2px;
    border-radius: 40% 40% 2px 2px;
    background: var(--bender-ridge);
  }

  .bender-lever {
    position: absolute;
    top: -8px;
    width: 14px;
    height: 27px;
    margin-left: -7px;
    border-radius: 5px 5px 3px 3px;
    background: var(--bender-lever);
    box-shadow:
      inset 0 2px 1px rgb(255 255 255 / 0.35),
      0 5px 6px rgb(0 0 0 / 0.7);
  }

  :global(.is-jupiter) .bender {
    background: var(--bender-slot);
  }

  :global(.is-jupiter) .bender::before {
    content: none;
  }

  .bender-glass {
    position: absolute;
    left: 0;
    top: -7px;
    width: 86px;
    height: 30px;
    overflow: visible;
  }

  .bender-stop-shine {
    stop-color: var(--bender-glass-shine);
  }

  .bender-stop-hi {
    stop-color: var(--bender-glass-hi);
  }

  .bender-stop-mid {
    stop-color: var(--bender-glass);
  }

  .bender-stop-deep {
    stop-color: var(--bender-glass-deep);
  }

  .bender-stop-shade {
    stop-color: var(--bender-glass-shade);
  }

  .bender-ridges,
  .bender-rim,
  .bender-edge,
  .bender-grip-edge {
    fill: none;
    stroke: var(--bender-glass-shine);
    stroke-linecap: round;
  }

  .bender-rib {
    fill: none;
    stroke: var(--bender-glass-hi);
    stroke-width: 1.7;
    stroke-linecap: round;
    opacity: 0.75;
  }

  .bender-rim {
    stroke-width: 1;
    opacity: 0.4;
  }

  .bender-edge {
    stroke-width: 0.6;
    opacity: 0.65;
  }

  .bender-grip-edge {
    stroke-width: 0.6;
    opacity: 0.55;
  }

  .bender-grip-fold {
    fill: none;
    stroke: var(--bender-glass-hi);
    stroke-width: 0.8;
    stroke-linecap: round;
    opacity: 0.4;
  }

  .bender-root {
    fill: var(--bender-glass-hi);
    opacity: 0.7;
  }
</style>
