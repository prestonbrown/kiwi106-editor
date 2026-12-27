<script lang="ts">
  import { app } from '../state.svelte';

  interface Props {
    /** The name alone, without the firmware and device number. */
    brief?: boolean;
  }
  let { brief = false }: Props = $props();
</script>

<span class={['connect-status', { 'is-brief': brief }]} data-status={app.status} title={app.device && app.status === 'connected' ? `Device ID ${app.device.deviceId + 1}` : undefined}>
  <span class="connect-status-led"></span>
  {#if app.status === 'connected' && app.device}
    {brief ? app.transportName : `${app.transportName} · firmware ${app.device.programVersion}`}
  {:else if app.status === 'searching'}
    Searching…
  {:else}
    Not connected
  {/if}
</span>

<style>
  .connect-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 14em;
    font-size: 13px;
  }

  .connect-status.is-brief {
    min-width: 0;
  }

  .connect-status-led {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--color-text-dim);
  }

  [data-status='connected'] .connect-status-led {
    background: var(--color-ok);
    box-shadow: 0 0 6px var(--color-ok);
  }

  [data-status='searching'] .connect-status-led {
    background: var(--color-warn);
  }

  [data-status='error'] .connect-status-led {
    background: var(--color-error);
  }
</style>
