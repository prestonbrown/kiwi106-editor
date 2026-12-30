<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tablet } from '../tablet.svelte';

  // The instrument's case: black end cheeks, brushed top strip with screws, and a body laid out
  // at a fixed width that scales to the window like a plugin UI. A body that flows is laid out at the
  // window's own width on a tablet, and its parts style themselves for fingers under `.panel-shell-touch`.
  interface Props {
    designWidth?: number;
    flows?: boolean;
    strip?: Snippet;
    children: Snippet;
  }
  let { designWidth = 1880, flows = false, strip, children }: Props = $props();
  const touch = $derived(flows && tablet.current);

  let fitWidth = $state(1880);
  const zoom = $derived(Math.min(1.25, fitWidth / designWidth));
</script>

<div class="panel-shell-fit" bind:clientWidth={fitWidth}>
  <div class={['panel-shell', { 'panel-shell-touch': touch }]} style:width={touch ? null : `${designWidth}px`} style:zoom={touch ? null : zoom}>
    <div class="panel-shell-cheek"></div>
    <div class="panel-shell-body">
      {#if strip}
        <div class="panel-shell-strip">
          <span class="kp-screw"></span>
          {@render strip()}
          <span class="kp-screw"></span>
        </div>
      {/if}
      {@render children()}
    </div>
    <div class="panel-shell-cheek panel-shell-cheek-right"></div>
  </div>
</div>

<style>
  .panel-shell-fit {
    width: 100%;
  }

  .panel-shell {
    display: flex;
    border-radius: 10px;
    overflow: hidden;
    box-shadow:
      0 30px 60px rgb(0 0 0 / 0.6),
      0 10px 20px rgb(0 0 0 / 0.5);
  }

  /* Molded black end pieces */
  .panel-shell-cheek {
    width: 34px;
    flex: none;
    background:
      var(--kiwi-grain),
      linear-gradient(90deg, #0f0d0e, var(--kiwi-cheek-hi) 35%, var(--kiwi-cheek) 70%, #0c0a0b);
    box-shadow: inset -2px 0 3px rgb(0 0 0 / 0.6);
  }

  .panel-shell-cheek-right {
    transform: scaleX(-1);
  }

  .panel-shell-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    background: var(--kiwi-panel);
  }

  /* Brushed top edge strip with the rear legends */
  .panel-shell-strip {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 14px;
    background:
      var(--kiwi-grain),
      linear-gradient(180deg, #4b4c4e, #3e3f41);
    border-bottom: 2px solid #2a2a2c;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.12);
  }

  .panel-shell-touch .panel-shell-cheek {
    width: 10px;
  }

  .panel-shell-touch .panel-shell-body {
    min-width: 0;
  }

  .panel-shell-touch .panel-shell-strip {
    flex-wrap: wrap;
    gap: 8px;
    padding: 6px 10px;
  }

  .panel-shell-touch .panel-shell-strip .kp-screw {
    display: none;
  }
</style>
