<script lang="ts">
  import { app } from '../state.svelte';
  import { Confirm } from './confirm.svelte';

  // Shown while the only copy of the synth's pattern and sequence edits is here.
  const discard = new Confirm(4000);
</script>

{#if app.savedBuffers && app.namesProgress === null && !app.jobRunning}
  <div class="kept-notice" role="status">
    <span class="kept-notice-text">Unsaved pattern and sequence kept.</span>
    <button class="kept-notice-key" disabled={!app.canRestore} title="Send them back to the synth they came from" onclick={() => (discard.disarm(), app.restoreSaved())}>Restore</button>
    <button class="kept-notice-key" onclick={() => discard.press(app.savedBuffers) && app.discardSaved()}>{discard.armed(app.savedBuffers) ? 'Discard?' : 'Discard'}</button>
  </div>
{/if}

<style>
  .kept-notice {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .kept-notice-text {
    color: var(--color-error);
    font-size: 13px;
  }

  @media (pointer: coarse) {
    .kept-notice-key {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
