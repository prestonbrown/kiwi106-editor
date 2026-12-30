<script lang="ts">
  import { PROBLEMS } from '../connection';
  import { app } from '../state.svelte';
  import PortSelects from './PortSelects.svelte';

  // What to do with no synth connected. The panel below stays out of use until there is one.
  const noMidi = $derived(app.midiAccess === 'unavailable');
  const busy = $derived(app.status === 'searching' || app.waiting);
</script>

<section class="start-card" aria-labelledby="start-title">
  <h2 id="start-title">Connect your Kiwi-106</h2>
  {#if noMidi}
    <p class="start-card-problem">{PROBLEMS.unavailable}</p>
  {:else}
    <ol class="start-card-steps">
      <li>Plug in both MIDI cables: synth Out to interface In, interface Out to synth In.</li>
      <li>Leave the ports on Any, or choose the ones you used.</li>
      <li>Press Connect.</li>
    </ol>
  {/if}
  <div class="start-card-row">
    {#if !noMidi}
      <PortSelects />
      <button class="is-primary" disabled={busy} onclick={() => app.connect()}>{app.status === 'searching' ? 'Searching…' : 'Connect'}</button>
    {/if}
    <button class="start-card-demo" disabled={app.waiting} onclick={() => app.connectDemo()}>Try the demo synth</button>
  </div>
</section>

<style>
  .start-card {
    max-width: 44em;
    margin: 12px auto;
    padding: 14px 20px 16px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  .start-card h2 {
    font-size: 17px;
  }

  .start-card-steps {
    margin: 8px 0 12px;
    padding-left: 20px;
    line-height: 1.6;
  }

  .start-card-problem {
    color: var(--color-warn);
  }

  .start-card-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .start-card-demo {
    margin-left: auto;
  }

  @media (pointer: coarse) {
    .start-card button {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
