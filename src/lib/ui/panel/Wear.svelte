<script lang="ts">
  // Forty years of gigging, printed over the panel and under its controls. Positions sit in the
  // panel's blank areas so nothing is hard to read.
  interface Props {
    compact: boolean;
    w: number;
    h: number;
  }
  let { compact, w, h }: Props = $props();

  interface Burn {
    x: number;
    y: number;
    r: number;
    turn: number;
  }
  const burns = $derived<Burn[]>(
    compact
      ? [{ x: 492, y: 104, r: 5, turn: 62 }, { x: 131, y: 451, r: 6, turn: 8 }]
      : [{ x: 408, y: 116, r: 7, turn: 14 }, { x: 1561, y: 291, r: 8, turn: -6 }],
  );
  /** On the ninth white key from the left, running in from its front edge. */
  const KEY_BURN: Burn = { x: 585, y: 571, r: 6.5, turn: 83 };
  const ring = $derived(compact ? { x: 262, y: 452, r: 30 } : { x: 1742, y: 232, r: 38 });
  const dents = $derived(compact ? [[38, 442, 6], [488, 262, 4]] : [[1620, 78, 7], [352, 303, 5], [1108, 306, 4]]);
  const scratches = $derived(
    compact
      ? ['M8 262 L30 300 M12 258 L27 290', 'M210 447 L238 438', 'M476 270 L502 258']
      : ['M1470 92 L1548 71 M1482 94 L1530 82', 'M210 122 L300 134 M236 121 L268 126', 'M1600 262 L1688 279', 'M60 262 L98 281'],
  );
</script>

{#snippet burn(b: Burn)}
  <g transform="translate({b.x} {b.y}) rotate({b.turn})">
    <ellipse rx={b.r * 3.1} ry={b.r * 1.7} fill="#a9782e" opacity="0.13" filter="url(#wear-stain)" />
    <ellipse rx={b.r * 2.1} ry={b.r} fill="url(#wear-char)" filter="url(#wear-rough)" />
    <path d="M{-b.r * 1.5} {b.r * 0.62} Q0 {b.r * 1.15} {b.r * 1.5} {b.r * 0.62}" fill="none" stroke="#c9b08a" stroke-width="0.6" opacity="0.4" filter="url(#wear-rough)" />
  </g>
{/snippet}

<svg class="wear" viewBox="0 0 {w} {h}" aria-hidden="true">
  <defs>
    <filter id="wear-rough" x="-40%" y="-40%" width="180%" height="180%">
      <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves="3" seed="4" />
      <feDisplacementMap in="SourceGraphic" scale="3.4" />
    </filter>
    <filter id="wear-stain" x="-40%" y="-40%" width="180%" height="180%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="12" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="5" />
      <feGaussianBlur stdDeviation="0.5" />
    </filter>
    <filter id="wear-soft"><feGaussianBlur stdDeviation="7" /></filter>
    <radialGradient id="wear-char">
      <stop offset="0" stop-color="#3b2b20" />
      <stop offset="0.35" stop-color="#0d0705" />
      <stop offset="0.62" stop-color="#1c0f08" />
      <stop offset="0.8" stop-color="#5b371b" stop-opacity="0.85" />
      <stop offset="1" stop-color="#8a5f2c" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="wear-dent" cy="0.36">
      <stop offset="0" stop-color="#000" stop-opacity="0.55" />
      <stop offset="0.7" stop-color="#000" stop-opacity="0.2" />
      <stop offset="0.86" stop-color="#fff" stop-opacity="0.26" />
      <stop offset="1" stop-color="#fff" stop-opacity="0" />
    </radialGradient>
  </defs>

  <!-- Grime where hands and dust collect: the edges and around the key rows -->
  <g filter="url(#wear-soft)" fill="none" opacity="0.5" class="wear-grime">
    <rect x="0" y="0" width={w} height={compact ? h : 298} stroke-width="13" />
    {#if compact}
      <path d="M70 330 H470 M20 440 H500" stroke-width="7" opacity="0.7" />
    {:else}
      <path d="M480 240 H1410" stroke-width="8" opacity="0.8" />
      <path d="M44 300 H1812" stroke-width="6" />
    {/if}
  </g>

  <!-- Coffee -->
  <g filter="url(#wear-stain)" fill="none" class="wear-coffee">
    <circle cx={ring.x} cy={ring.y} r={ring.r} stroke-width="2.6" opacity="0.5" />
    <circle cx={ring.x} cy={ring.y} r={ring.r - 2} stroke-width="0.8" class="wear-coffee-edge" opacity="0.6" />
    <circle cx={ring.x} cy={ring.y} r={ring.r - 6} stroke-width="10" opacity="0.1" />
    <circle cx={ring.x + ring.r + 13} cy={ring.y - 9} r="2.4" class="wear-drop" opacity="0.4" />
    <circle cx={ring.x + ring.r + 19} cy={ring.y - 3} r="1.2" class="wear-drop" opacity="0.45" />
  </g>

  {#each scratches as d (d)}
    <path {d} fill="none" stroke="#000" stroke-width="0.7" opacity="0.4" transform="translate(0 0.7)" />
    <path {d} fill="none" stroke="#d9dade" stroke-width="0.45" opacity="0.5" />
  {/each}
  {#each dents as [x, y, r] (x)}<ellipse cx={x} cy={y} rx={r} ry={r * 0.72} fill="url(#wear-dent)" />{/each}

  <!-- Cigarettes, left to burn down where they were set -->
  {#each burns as b (b.x)}{@render burn(b)}{/each}
</svg>

{#if !compact}
  <!-- Over the keys: one left hanging off the front of a white key -->
  <svg class="wear wear-on-keys" viewBox="0 0 {w} {h}" aria-hidden="true">{@render burn(KEY_BURN)}</svg>
{/if}

<style>
  .wear {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: var(--z-raised);
  }

  .wear-grime {
    stroke: var(--wear-grime);
  }

  .wear-coffee {
    stroke: var(--wear-coffee);
  }

  .wear-coffee-edge {
    stroke: var(--wear-coffee-edge);
  }

  .wear-drop {
    fill: var(--wear-coffee);
    stroke: none;
  }

  .wear-on-keys {
    z-index: calc(var(--z-raised) + 1);
  }
</style>
