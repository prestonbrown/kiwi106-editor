<script lang="ts">
  import type { Snippet } from 'svelte';

  // One printed panel surface: matte grain, light from above, screws in the lower corners.
  interface Props {
    /** 'main' is the upper control panel; 'sub' a darker panel below it. */
    variant?: 'main' | 'sub';
    children: Snippet;
  }
  let { variant = 'main', children }: Props = $props();
</script>

<div class={['panel-board', 'kp-plastic', `panel-board-${variant}`]}>
  {@render children()}
  <div class="panel-board-screws"><span class="kp-screw"></span><span class="kp-screw"></span></div>
</div>

<style>
  .panel-board {
    position: relative;
    padding: 6px 14px 14px;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      inset 0 -1px 0 rgb(0 0 0 / 0.4);
  }

  .panel-board-sub {
    border-top: 3px solid #2c2c2e;
  }

  .panel-board-screws {
    position: absolute;
    inset: auto 6px 6px 6px;
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }

  :global(.panel-shell-touch) .panel-board {
    padding: 6px 8px 18px;
  }
</style>
