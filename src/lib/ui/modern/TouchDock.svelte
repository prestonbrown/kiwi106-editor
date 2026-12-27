<script lang="ts">
  import { layout } from '../layout.svelte';
  import { def } from '../patchValues.svelte';
  import { settingName } from './find';
  import { session } from './session.svelte';

  // For fingers: what Shift and a double-click do with a mouse, under the thumbs whatever is scrolled into view.
  const current = $derived(session.current ? def(session.current) : null);
</script>

<div class="mv-dock mv-only-coarse">
  <button class={['mv-btn', { 'is-on': layout.keys }]} aria-pressed={layout.keys} title="Keys to play the sound" onclick={() => layout.toggleKeys()}>Keys</button>
  <button class={['mv-btn', { 'is-on': session.fine }]} aria-pressed={session.fine} title="Fine: a tenth of the movement" onclick={() => (session.fine = !session.fine)}>Fine</button>
  <button class="mv-btn mv-btn-reset" disabled={!session.current} title="Back to the new-patch value" onclick={() => session.resetCurrent()}>
    Reset{#if current}<span class="mv-btn-note">{current.section} {settingName(current)}</span>{/if}
  </button>
</div>
