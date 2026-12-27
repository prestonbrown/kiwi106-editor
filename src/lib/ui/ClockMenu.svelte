<script lang="ts">
  import { app } from '../state.svelte';
  import Led from './panel/Led.svelte';

  // Sources are listed by name, less the synth's own port, whose clock would go round in a loop.
  const sources = $derived(app.inputs.filter((p) => p.id !== app.inputId));
</script>

<label class="clock-menu" title="Which device sets the tempo of the arpeggiator, sequencer and patterns">
  Clock
  <select value={app.clockFrom} disabled={!app.client || app.demo} onfocus={() => app.listPorts()} onchange={(e) => app.setClockFrom(e.currentTarget.value)}>
    <option value="">Kiwi-106</option>
    {#each sources as p (p.id)}<option value={p.name}>{p.name}</option>{/each}
    {#if app.clockFrom && !sources.some((p) => p.name === app.clockFrom)}<option value={app.clockFrom}>{app.clockFrom} (not connected)</option>{/if}
  </select>
</label>
{#if app.clockFrom && app.client && !app.demo}
  <span class="clock-state" role="status">
    <Led on={app.clockBeat} />
    {#if app.clockBpm === null}No clock{:else if !app.clockRunning}Waiting for the beat{:else}{app.clockBpm.toFixed(0)} BPM{/if}
  </span>
{/if}

<style>
  .clock-menu {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-dim);
    font-size: 12px;
  }

  .clock-menu select {
    max-width: 14em;
  }

  .clock-state {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 6em;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  @media (pointer: coarse) {
    .clock-menu select {
      min-height: 44px;
    }
  }
</style>
