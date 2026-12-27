<script lang="ts">
  import { app } from '../state.svelte';

  const ports = $derived([
    { label: 'MIDI out', list: app.outputs, id: app.outputId, choose: (id: string) => (app.outputId = id) },
    { label: 'MIDI in', list: app.inputs, id: app.inputId, choose: (id: string) => (app.inputId = id) },
  ]);
</script>

{#each ports as port (port.label)}
  <label class="port-select">
    {port.label}
    <select value={port.id} disabled={app.midiAccess === 'unavailable'} onfocus={() => app.listPorts()} onchange={(e) => port.choose(e.currentTarget.value)}>
      <option value="">Any</option>
      {#each port.list as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
    </select>
  </label>
{/each}

<style>
  .port-select {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    color: var(--color-text-dim);
    font-size: 12px;
  }

  .port-select select {
    max-width: 14em;
  }

  @media (pointer: coarse) {
    .port-select select {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
