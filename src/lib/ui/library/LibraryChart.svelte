<script lang="ts">
  import { patchDigits, PATCHES_PER_GROUP } from '../../protocol/patch';
  import type { Desk } from './desk.svelte';
  import type { PatchDrag } from './drag.svelte';
  import LibrarySlot from './LibrarySlot.svelte';
  import type { Spot } from './picking';

  // One group of 64 patches as eight banks, from the synth's memory or from an opened file.
  interface Props {
    desk: Desk;
    drag: PatchDrag;
    source: number;
    group: number;
    /** Four banks across and two down, beside another chart. */
    half?: boolean;
    onpick: (spot: Spot, e: MouseEvent) => void;
  }
  let { desk, drag, source, group, half = false, onpick }: Props = $props();
</script>

<div class={['library-chart', { 'is-half': half }]} data-list data-across={8}>
  {#each Array(8) as _, bank (bank)}
    <div class="library-bank">
      <h3 class="kp-bar kp-bar-small library-bank-title">BANK {bank + 1}</h3>
      {#each Array(8) as _, patch (patch)}
        {const index = $derived(group * PATCHES_PER_GROUP + bank * 8 + patch)}
        <LibrarySlot {desk} {drag} spot={{ source, index }} number={patchDigits(index)} {onpick} />
      {/each}
    </div>
  {/each}
</div>

<style>
  .library-chart {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 10px;
    padding: 0 4px 8px;
  }

  .library-chart.is-half {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    row-gap: 14px;
    padding: 0;
  }

  .library-bank {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .library-bank-title {
    margin-bottom: 4px;
  }

  /* Banks four across, two beside another chart. */
  :global(.panel-shell-touch) .library-chart {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px 6px;
    padding: 0;
  }

  /* Room to scroll the last rows clear of the bar */
  :global(.panel-shell-touch .panel-board:has(.library-bar)) .library-chart:not(.is-half) {
    padding-bottom: 130px;
  }

  :global(.panel-shell-touch) .library-chart.is-half {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  :global(.panel-shell-touch) .library-bank {
    gap: 2px;
  }

  :global(.panel-shell-touch) .library-bank-title {
    margin-bottom: 0;
  }
</style>
