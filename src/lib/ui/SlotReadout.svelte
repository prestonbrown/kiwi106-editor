<script lang="ts">
  // A slot chooser drawn as a readout on dark glass; scrolling steps through the slots.
  // Themed by --slot-readout-ink, --kiwi-readout-bg and --kiwi-readout-font.
  interface Props {
    /** Names the control for screen readers. */
    label: string;
    value: number;
    /** The text for each choice; its index is the value. */
    options: string[];
    /** The setting it shows, for finding it on the page. */
    param?: string;
    /** Marked as different from the loaded sound. */
    changed?: boolean;
    onchange: (value: number) => void;
  }
  let { label, param, changed = false, value, options, onchange }: Props = $props();

  function wheel(e: WheelEvent) {
    // A sideways wheel scrolls the page, not the slot.
    if (e.deltaY === 0) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(options.length - 1, value + (e.deltaY < 0 ? 1 : -1)));
    if (next !== value) onchange(next);
  }
</script>

<select class={['slot-readout', { 'is-changed': changed }]} data-param={param} aria-label={label} {value} onwheel={wheel} onchange={(e) => onchange(Number(e.currentTarget.value))}>
  {#each options as text, i (i)}
    <option value={i}>{text}</option>
  {/each}
</select>

<style>
  /* Wide enough for a slot number and a 20-character name */
  .slot-readout {
    appearance: none;
    width: 25ch;
    box-sizing: content-box;
    padding: 6px 8px;
    border: 0;
    border-radius: 3px;
    font-family: var(--kiwi-readout-font);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--slot-readout-ink);
    text-shadow: 0 0 6px color-mix(in srgb, var(--slot-readout-ink) 60%, transparent);
    background: linear-gradient(160deg, rgb(255 255 255 / 0.1) 0%, rgb(255 255 255 / 0) 35%), var(--kiwi-readout-bg);
    box-shadow:
      inset 0 2px 6px #000,
      inset 0 0 0 1px #000,
      0 1px 0 rgb(255 255 255 / 0.18);
    cursor: pointer;
  }

  .slot-readout option {
    color: var(--slot-readout-ink);
    background: var(--kiwi-readout-bg);
  }
</style>
