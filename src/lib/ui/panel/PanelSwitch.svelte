<script lang="ts">
  import type { Snippet } from 'svelte';

  // Two-position slide switch, as on the DCO PWM, VCF polarity and VCA mode controls.
  interface Props {
    /** true: lever up. */
    up: boolean;
    upLabel: Snippet;
    downLabel: Snippet;
    onchange: (up: boolean) => void;
    title?: string;
  }
  let { up, upLabel, downLabel, onchange, title }: Props = $props();
</script>

<div class="panel-switch">
  <span class="panel-switch-legend">{@render upLabel()}</span>
  <button class="panel-switch-well" {title} role="switch" aria-checked={up} onclick={() => onchange(!up)}>
    <span class={['panel-switch-lever', { 'is-up': up }]}></span>
  </button>
  <span class="panel-switch-legend">{@render downLabel()}</span>
</div>

<style>
  .panel-switch {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 36px;
  }

  .panel-switch-legend {
    font-family: var(--font-print);
    font-size: 9.5px;
    color: var(--kiwi-print);
    text-align: center;
    line-height: 1.1;
    min-height: 1.1em;
  }

  .panel-switch-well {
    position: relative;
    width: 14px;
    height: 34px;
    padding: 0;
    border-radius: 2px;
    background: linear-gradient(90deg, #000, #1b1b1c 50%, #0a0a0b);
    box-shadow:
      inset 0 2px 4px #000,
      0 1px 0 rgb(255 255 255 / 0.2);
  }

  .panel-switch-well:active:not(:disabled) {
    transform: none;
  }

  .panel-switch-lever {
    position: absolute;
    left: 2px;
    right: 2px;
    height: 15px;
    bottom: 2px;
    border-radius: 1px;
    background: linear-gradient(180deg, #6c6c70, #2a2a2d 40%, #0e0e10);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.35),
      0 2px 3px rgb(0 0 0 / 0.7);
    transition: bottom 90ms ease-out;
  }

  .panel-switch-lever::after {
    content: '';
    position: absolute;
    left: 2px;
    right: 2px;
    top: 6px;
    height: 2px;
    background: #fff;
  }

  .panel-switch-lever.is-up {
    bottom: 17px;
  }

  :global(.panel-shell-touch) .panel-switch {
    width: var(--panel-touch);
  }

  :global(.panel-shell-touch) .panel-switch-legend {
    font-size: 12px;
  }

  /* The slot keeps its size; the finger has more than it. */
  :global(.panel-shell-touch) .panel-switch-well::before {
    content: '';
    position: absolute;
    inset: -5px -15px;
  }
</style>
