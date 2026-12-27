<script lang="ts">
  import { getParam, paramMax, type ParamDef } from '../protocol/patch';

  interface Props {
    def: ParamDef;
    data: Uint8Array;
    rev: number;
    onchange: (value: number) => void;
    disabled?: boolean;
    /** Formats a raw value for display; defaults to the option name or the number. */
    format?: (value: number) => string;
  }
  let { def, data, rev, onchange, disabled = false, format }: Props = $props();

  const value = $derived.by(() => {
    void rev;
    return getParam(data, def);
  });
  const max = $derived(paramMax(def));
  const isFader = $derived(def.kind === 'u12');
  const isToggle = $derived(def.options?.length === 2 && def.options[0] === 'Off' && def.options[1] === 'On');
  const isSegmented = $derived(!!def.options && !isToggle && def.options.length <= 6);
  const isSelect = $derived(!!def.options && def.options.length > 6);

  function display(v: number): string {
    if (format) return format(v);
    if (def.options) return def.options[v] ?? String(v);
    return String(v);
  }

  function onWheel(e: WheelEvent) {
    if (disabled) return;
    e.preventDefault();
    const step = def.kind === 'u12' ? (e.shiftKey ? 1 : 32) : 1;
    onchange(Math.max(0, Math.min(max, value + (e.deltaY < 0 ? step : -step))));
  }
</script>

{#if isFader}
  <label class="param-fader" title="{def.label}: {value} of {max}">
    <span class="param-fader-value">{display(value)}</span>
    <input
      class="param-fader-input"
      type="range"
      min="0"
      {max}
      {value}
      {disabled}
      onwheel={onWheel}
      oninput={(e) => onchange(+e.currentTarget.value)}
      ondblclick={() => onchange(0)}
    />
    <span class="param-fader-label">{def.label}</span>
  </label>
{:else if isToggle}
  <button
    class={["param-toggle", { "is-on": value === 1 }]}
    {disabled}
    aria-pressed={value === 1}
    onclick={() => onchange(value ? 0 : 1)}
  >
    <span class="param-toggle-led"></span>{def.label}
  </button>
{:else if isSegmented}
  <div class="param-segmented" role="radiogroup" aria-label={def.label}>
    <span class="param-label">{def.label}</span>
    <div class="param-segmented-buttons">
      {#each def.options! as opt, i (i)}
        <button role="radio" aria-checked={value === i} class={{ "is-on": value === i }} {disabled} onclick={() => onchange(i)}>{opt}</button>
      {/each}
    </div>
  </div>
{:else if isSelect}
  <label class="param-select">
    <span class="param-label">{def.label}</span>
    <select {value} {disabled} onchange={(e) => onchange(+e.currentTarget.value)}>
      {#each def.options! as opt, i (i)}
        <option value={i}>{opt}</option>
      {/each}
    </select>
  </label>
{:else}
  <label class="param-number">
    <span class="param-label">{def.label}</span>
    <input type="range" min="0" {max} {value} {disabled} onwheel={onWheel} oninput={(e) => onchange(+e.currentTarget.value)} />
    <span class="param-number-value">{display(value)}</span>
  </label>
{/if}

<style>
  .param-label {
    color: var(--color-text-dim);
    font-size: 12px;
  }

  .param-fader {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 58px;
  }

  .param-fader-value {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--color-accent);
    min-height: 1em;
  }

  .param-fader-input {
    writing-mode: vertical-lr;
    direction: rtl;
    height: 140px;
    width: 24px;
    accent-color: var(--color-accent);
    cursor: ns-resize;
  }

  .param-fader-label {
    font-size: 12px;
    color: var(--color-text-dim);
    text-align: center;
    line-height: 1.15;
  }

  .param-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }

  .param-toggle-led {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--color-led-off);
  }

  .param-toggle.is-on .param-toggle-led {
    background: var(--color-accent);
    box-shadow: 0 0 6px var(--color-accent);
  }

  .param-segmented {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .param-segmented-buttons {
    display: flex;
  }

  .param-segmented-buttons button {
    border-radius: 0;
    padding: 4px 8px;
    font-size: 12px;
    margin-left: -1px;
  }

  .param-segmented-buttons button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
    margin-left: 0;
  }

  .param-segmented-buttons button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }

  .param-segmented-buttons button.is-on {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-bg);
    position: relative;
  }

  .param-select,
  .param-number {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .param-number input {
    accent-color: var(--color-accent);
  }

  .param-number-value {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--color-accent);
  }
</style>
