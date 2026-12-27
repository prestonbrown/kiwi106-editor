<script lang="ts">
  import type { Snippet } from 'svelte';

  // A titled group on a sub panel: small red bar, controls in a row beneath.
  interface Props {
    title: string;
    children: Snippet;
  }
  let { title, children }: Props = $props();
</script>

<section class="panel-section">
  <h3 class="kp-bar kp-bar-small"><span class="kp-bar-pill">{title}</span></h3>
  <div class="kp-row">{@render children()}</div>
</section>

<style>
  .panel-section {
    display: flex;
    flex-direction: column;
    margin: 0 12px 10px 0;
  }

  /* Sections in one row share a baseline, whatever their controls' heights */
  .panel-section .kp-row {
    flex: 1;
  }
</style>
