<script lang="ts">
  import { stepByKey, stepByWheel } from '../steps';

  // A Juno-style slide pot: recessed slot, printed tick scale, molded black cap with a white line.
  interface Props {
    value: number;
    max: number;
    label?: string;
    /** What a screen reader calls it, where the label alone is not enough. */
    name?: string;
    /** Printed scale: 0-10, or the HPF's 0-3. */
    scale?: 'ten' | 'hpf';
    onchange: (v: number) => void;
    height?: number;
    /** Slot and cap only, for a panel that prints its own scale and legend. `label` still names it. */
    bare?: boolean;
    /** The cap has gone missing: just the metal post it pushed onto. */
    capless?: boolean;
  }
  let { value, max, label = '', name, scale = 'ten', onchange, height = 118, bare = false, capless = false }: Props = $props();

  const capHeight = $derived(bare ? 12 : 18);

  let dragging = $state(false);
  let track: HTMLDivElement;
  const ratio = $derived(max > 0 ? value / max : 0);
  const marks = $derived(scale === 'hpf' ? ['3', '2', '1', '0'] : ['10', '', '', '', '', '5', '', '', '', '', '0']);
  const plainLabel = $derived(label.replace(/<[^>]+>/g, ' '));

  function fromPointer(clientY: number) {
    const r = track.getBoundingClientRect();
    // Screen pixels: the panel is zoomed, so the cap's share of the slot is measured, not assumed.
    const half = (r.height * capHeight) / height / 2;
    const t = 1 - (clientY - r.top - half) / (r.height - 2 * half);
    onchange(Math.round(Math.max(0, Math.min(1, t)) * max));
  }

  function down(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
    fromPointer(e.clientY);
  }

  function move(e: PointerEvent) {
    if (dragging) fromPointer(e.clientY);
  }

  function key(e: KeyboardEvent) {
    const next = stepByKey(e, value, max);
    if (next === null) return;
    onchange(next);
    e.preventDefault();
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    onchange(stepByWheel(e, value, max));
  }
</script>

<div class={['fader', { 'is-bare': bare }]} style:--fader-h="{height}px" style:--cap-h="{capHeight}px">
  {#if label && !bare}<span class="fader-label">{@html label}</span>{/if}
  <div
    class={['fader-body', { 'is-dragging': dragging }]}
    role="slider"
    tabindex="0"
    aria-label={name ?? plainLabel}
    aria-valuemin={0}
    aria-valuemax={max}
    aria-valuenow={value}
    title="{plainLabel}: {value} of {max}"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={() => (dragging = false)}
    onpointercancel={() => (dragging = false)}
    onkeydown={key}
    onwheel={wheel}
    style:--fader-at={ratio}
  >
    {#if !bare}
      <div class="fader-scale fader-scale-left">
        {#each marks as m, i (i)}<span class={['fader-tick', { 'is-major': m !== '' }]}><em>{m}</em></span>{/each}
      </div>
    {/if}
    <div class="fader-slot" bind:this={track}>
      <div class={capless ? 'fader-post' : 'fader-cap'} style:bottom="calc({ratio} * (100% - {capHeight}px))">
        {#if !capless}<span class="fader-cap-line"></span>{/if}
      </div>
    </div>
    {#if !bare}
      <div class="fader-scale fader-scale-right">
        {#each marks as m, i (i)}<span class={['fader-tick', { 'is-major': m !== '' }]}></span>{/each}
      </div>
    {/if}
    {#if dragging}<span class="fader-readout">{value}</span>{/if}
  </div>
</div>

<style>
  .fader {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    width: 48px;
    user-select: none;
  }

  .fader-label {
    font-family: var(--font-print);
    font-size: 10.5px;
    line-height: 1.1;
    color: var(--kiwi-print);
    text-align: center;
    min-height: 2.3em;
    display: flex;
    align-items: flex-end;
    letter-spacing: 0.03em;
    text-shadow: 0 1px 0 rgb(0 0 0 / 0.35);
  }

  .fader-body {
    position: relative;
    display: flex;
    gap: 3px;
    height: var(--fader-h);
    cursor: ns-resize;
    touch-action: none;
    outline: none;
  }

  .fader-body:focus-visible .fader-cap {
    box-shadow:
      0 0 0 2px var(--kiwi-blue-stripe),
      0 4px 6px rgb(0 0 0 / 0.6);
  }

  .fader-scale {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 9px 0;
    width: 11px;
  }

  .fader-tick {
    position: relative;
    height: 1px;
    width: 5px;
    background: var(--kiwi-print);
    opacity: 0.9;
  }

  .fader-scale-left .fader-tick {
    margin-left: auto;
  }

  .fader-tick.is-major {
    width: 9px;
  }

  .fader-tick em {
    position: absolute;
    top: -5px;
    font-style: normal;
    font-size: 7.5px;
    color: var(--kiwi-print);
  }

  .fader-scale-left .fader-tick em {
    right: 11px;
  }

  /* A slot cut into the panel: dark well with a lit lower lip */
  .fader-slot {
    position: relative;
    z-index: var(--z-raised);
    width: 8px;
    border-radius: 4px;
    background: linear-gradient(90deg, #000 0%, var(--kiwi-slot) 40%, #252527 100%);
    box-shadow:
      inset 0 3px 4px rgb(0 0 0 / 0.9),
      inset 0 -1px 0 rgb(255 255 255 / 0.08),
      0 1px 0 rgb(255 255 255 / 0.18),
      0 -1px 0 rgb(0 0 0 / 0.3);
  }

  /* Molded cap: rounded top face catching light, darker skirt, drop shadow on the panel */
  .fader-cap {
    position: absolute;
    left: -11px;
    right: -11px;
    height: var(--cap-h);
    border-radius: 2px 2px 3px 3px;
    background:
      linear-gradient(180deg, #5a5a5e 0%, #2b2b2e 18%, #151517 55%, #050506 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      inset 0 -2px 0 rgb(0 0 0 / 0.6),
      inset 1px 0 0 rgb(255 255 255 / 0.06),
      inset -1px 0 0 rgb(0 0 0 / 0.4),
      0 4px 6px rgb(0 0 0 / 0.6),
      0 8px 10px rgb(0 0 0 / 0.25);
    transition: box-shadow 80ms;
  }

  .fader-body.is-dragging .fader-cap {
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.32),
      inset 0 -2px 0 rgb(0 0 0 / 0.6),
      0 6px 9px rgb(0 0 0 / 0.65),
      0 12px 14px rgb(0 0 0 / 0.25);
  }

  /* Flat steel tab standing up out of the slot, seen from just in front */
  .fader-post {
    position: absolute;
    left: 50%;
    width: 4.4px;
    height: var(--cap-h);
    transform: translateX(-50%);
    border-radius: 0.8px;
    background:
      linear-gradient(180deg, #f2f1ec 0 16%, transparent 16%),
      linear-gradient(90deg, #6f6e6a, #c9c7c0 35%, #97958f 70%, #55544f);
    box-shadow:
      0 0 0 0.5px #000,
      0 3px 3px rgb(0 0 0 / 0.7);
  }

  .fader-body:focus-visible .fader-post {
    box-shadow: 0 0 0 1.5px var(--kiwi-blue-stripe);
  }

  .fader-cap-line {
    position: absolute;
    left: 4px;
    right: 4px;
    top: 7px;
    height: 2px;
    border-radius: 1px;
    background: linear-gradient(90deg, #f4f3ee 0 30%, transparent 30% 70%, #f4f3ee 70%);
  }

  .fader.is-bare {
    width: 27px;
  }

  .is-bare .fader-body {
    width: 100%;
    justify-content: center;
  }

  .is-bare .fader-slot {
    width: 5px;
    border-radius: 2px;
  }

  .is-bare .fader-cap-line {
    left: 1px;
    right: 1px;
    top: 4.5px;
    height: 1.6px;
  }

  .fader-readout {
    position: absolute;
    top: -20px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--kiwi-seg-bg);
    color: var(--kiwi-seg-on);
    text-shadow: 0 0 4px var(--kiwi-seg-on);
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 2px;
    box-shadow: inset 0 1px 3px #000;
    z-index: var(--z-overlay);
    pointer-events: none;
  }

  :global(.panel-shell-touch) .fader {
    width: 56px;
  }

  :global(.panel-shell-touch) .fader-label {
    font-size: 12px;
  }

  /* 44 px across for the finger */
  :global(.panel-shell-touch) .fader-body {
    gap: 7px;
  }
</style>
