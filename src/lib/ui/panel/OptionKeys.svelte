<script lang="ts">
  import PanelButton from './PanelButton.svelte';

  // A row of LED keys choosing one of several values, with a legend line above.
  interface Props {
    label?: string;
    options: readonly string[];
    value: number;
    onchange: (v: number) => void;
    color?: 'white' | 'orange' | 'blue';
    width?: number;
    /** CSS color for the legends, e.g. a page ink. */
    ink?: string;
  }
  let { label, options, value, onchange, color = 'blue', width = 36, ink }: Props = $props();
</script>

<div class="kp-group">
  {#if label}<span class="kp-legend kp-legend-line" style:color={ink}>{label}</span>{/if}
  <div class="kp-keys kp-keys-tight">
    {#each options as opt, i (i)}
      <PanelButton {color} {width} led={value === i} onclick={() => onchange(i)}>
        {#snippet top()}<span style:color={ink}>{@html opt}</span>{/snippet}
      </PanelButton>
    {/each}
  </div>
</div>
