<script lang="ts">
  import type { Snippet } from 'svelte';
  import Led from './Led.svelte';

  // A panel key with optional LED above it and printed legends above and below.
  interface Props {
    color?: 'white' | 'orange' | 'blue';
    /** undefined: no LED; true/false: LED lit or dark. */
    led?: boolean;
    /** Key looks held down (for keys without an LED). */
    pressed?: boolean;
    disabled?: boolean;
    top?: Snippet;
    bottom?: Snippet;
    onclick: () => void;
    title?: string;
    width?: number;
  }
  let { color = 'white', led, pressed = false, disabled = false, top, bottom, onclick, title, width = 40 }: Props = $props();
</script>

<div class="panel-button" style:--pb-w="{width}px">
  <div class="panel-button-top">{#if top}{@render top()}{/if}</div>
  {#if led !== undefined}<Led on={led} />{/if}
  <button class={['panel-button-key', `is-${color}`, { 'is-down': pressed }]} {title} aria-pressed={led ?? pressed} {disabled} {onclick}></button>
  <div class="panel-button-bottom">{#if bottom}{@render bottom()}{/if}</div>
</div>

<style>
  .panel-button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    width: var(--pb-w);
  }

  .panel-button-top,
  .panel-button-bottom {
    font-family: var(--font-print);
    font-size: 9.5px;
    line-height: 1.12;
    text-align: center;
    letter-spacing: 0.02em;
    color: var(--kiwi-print);
    text-shadow: 0 1px 0 rgb(0 0 0 / 0.3);
    white-space: nowrap;
  }

  .panel-button-top {
    margin-top: auto;
  }

  .panel-button-key {
    width: var(--pb-w);
    height: 24px;
    padding: 0;
    border-radius: 1px;
  }

  .panel-button-key.is-down {
    transform: translateY(2px);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.4),
      inset 0 -1px 0 var(--btn-edge),
      0 1px 2px rgb(0 0 0 / 0.5);
  }

  :global(.panel-shell-touch) .panel-button {
    width: max(var(--pb-w), var(--panel-touch));
  }

  :global(.panel-shell-touch) .panel-button-key {
    width: 100%;
    height: var(--panel-touch);
  }

  :global(.panel-shell-touch) .panel-button-top,
  :global(.panel-shell-touch) .panel-button-bottom {
    font-size: 11px;
  }
</style>
