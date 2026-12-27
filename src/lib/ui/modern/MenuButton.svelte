<script lang="ts">
  import type { Snippet } from 'svelte';

  // A quiet button that opens a panel under it. Escape or a press elsewhere closes the panel.
  interface Props {
    name: string;
    /** The label is a sign with no words, so the name stands for it. */
    iconOnly?: boolean;
    label: Snippet;
    /** Given what closes the menu, for an entry that leads elsewhere. */
    children: Snippet<[() => void]>;
  }
  let { name, iconOnly = false, label, children }: Props = $props();
  let open = $state(false);
  let root: HTMLDivElement;
  let button: HTMLButtonElement;

  function close() {
    open = false;
    button.focus();
  }
</script>

<svelte:window
  onpointerdown={(e) => open && !root.contains(e.target as Node) && (open = false)}
  onkeydown={(e) => e.key === 'Escape' && open && close()}
/>

<div class="mv-menu" bind:this={root}>
  <button bind:this={button} class="mv-btn mv-btn-quiet" aria-expanded={open} aria-label={iconOnly ? name : undefined} title={name} onclick={() => (open = !open)}>{@render label()}</button>
  {#if open}<div class="mv-menu-panel">{@render children(close)}</div>{/if}
</div>
