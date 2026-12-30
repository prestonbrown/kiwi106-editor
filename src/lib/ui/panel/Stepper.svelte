<script lang="ts">
  import SevenSeg from './SevenSeg.svelte';

  // A small LED readout with ▲/▼ keys, for settings that pick from a list.
  interface Props {
    label: string;
    value: number;
    max: number;
    onchange: (v: number) => void;
    /** Digits shown in the readout. */
    display?: (v: number) => string;
    /** Printed under the readout: the name of the current choice. */
    legend?: (v: number) => string;
    digits?: number;
  }
  let { label, value, max, onchange, display = (v) => String(v), legend, digits = 2 }: Props = $props();

  const shown = $derived(display(value).padStart(digits, ' ').slice(-digits));

  function wheel(e: WheelEvent) {
    e.preventDefault();
    onchange(Math.max(0, Math.min(max, value + (e.deltaY < 0 ? 1 : -1))));
  }
</script>

<div class="stepper" onwheel={wheel}>
  <span class="stepper-label">{label}</span>
  <div class="stepper-row">
    <SevenSeg text={shown} />
    <div class="stepper-keys">
      <button class="stepper-key" aria-label="{label} up" disabled={value >= max} onclick={() => onchange(value + 1)}>▲</button>
      <button class="stepper-key" aria-label="{label} down" disabled={value <= 0} onclick={() => onchange(value - 1)}>▼</button>
    </div>
  </div>
  {#if legend}<span class="stepper-legend">{legend(value)}</span>{/if}
</div>

<style>
  .stepper {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    min-width: 84px;
  }

  .stepper-label {
    font-family: var(--font-print);
    font-size: 9.5px;
    letter-spacing: 0.04em;
    color: var(--kiwi-print);
    text-transform: uppercase;
    white-space: nowrap;
  }

  .stepper-row {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .stepper-row :global(.seven-seg) {
    padding: 4px 6px;
  }

  .stepper-row :global(.seven-seg-digit) {
    width: 14px;
    height: 22px;
  }

  .stepper-keys {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .stepper-key {
    width: 20px;
    height: 14px;
    padding: 0;
    font-size: 7px;
    line-height: 14px;
    color: #444;
    border-radius: 1px;
  }

  .stepper-legend {
    font-family: var(--font-print);
    font-size: 9.5px;
    color: var(--kiwi-ink-orange);
    text-transform: uppercase;
    white-space: nowrap;
    letter-spacing: 0.03em;
  }

  :global(.panel-shell-touch) .stepper-label,
  :global(.panel-shell-touch) .stepper-legend {
    font-size: 12px;
  }

  :global(.panel-shell-touch) .stepper-key {
    width: var(--panel-touch);
    height: var(--panel-touch);
    font-size: 12px;
    line-height: var(--panel-touch);
  }
</style>
