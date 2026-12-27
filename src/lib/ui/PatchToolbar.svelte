<script lang="ts">
  import Nameplate from './panel/Nameplate.svelte';
  import { layout, VIEWS } from './layout.svelte';
</script>

<!-- The full layout shows the name on the synth itself. -->
{#if layout.view !== 'full'}<Nameplate />{/if}
<div class="patch-views patch-wear">
  <button class={['patch-view', { 'is-orange': layout.jupiter }]} aria-pressed={layout.jupiter} title="Show the Jupiter panel overlay" onclick={() => layout.toggleJupiter()}>Jupiter</button>
  <button class={['patch-view', { 'is-orange': layout.aged }]} aria-pressed={layout.aged} title="Show the panel worn and stained" onclick={() => layout.toggleAged()}>Aged</button>
</div>
<div class="patch-views" role="group" aria-label="Layout">
  {#each VIEWS as v (v.id)}
    <button class={['patch-view', { 'is-orange': layout.view === v.id }]} aria-pressed={layout.view === v.id} title={v.hint} onclick={() => layout.choose(v.id)}>{v.label}</button>
  {/each}
</div>

<style>
  .patch-views {
    display: flex;
    gap: 3px;
  }

  .patch-wear {
    margin-left: auto;
  }

  /* Narrow enough for every layout to fit beside the patch name in a 1280 px window */
  .patch-view {
    padding: 6px 7px;
    font-size: 12px;
    border-radius: 1px;
  }

  @media (pointer: coarse) {
    .patch-view {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
