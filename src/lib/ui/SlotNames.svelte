<script lang="ts">
  import { app } from '../state.svelte';
  import { type SlotKind, SLOT_PARAM } from '../midi/slotNames';
  import { SLOT_COUNT } from '../protocol/sequence';
  import { set, val } from './patchValues.svelte';
  import { readNames } from './readNames.svelte';
  import SlotChoice from './SlotChoice.svelte';

  // The chosen pattern and sequence as number and name, with a button that reads all the names.
  // It works on the shared app state, so it can be placed anywhere.
  // Themed by --kiwi-readout-* and --kiwi-print.
  interface Props {
    /** Adds an on/off switch beside each readout. */
    switches?: boolean;
  }
  let { switches = false }: Props = $props();

  const KINDS: { kind: SlotKind; enable: string }[] = [
    { kind: 'pattern', enable: 'patternEnable' },
    { kind: 'sequence', enable: 'seqEnable' },
  ];
</script>

<div class="slot-names">
  {#each KINDS as { kind, enable } (kind)}
    <div class="slot-names-row">
      <span class="slot-names-label">{kind}</span>
      <SlotChoice {kind} onchange={set(SLOT_PARAM[kind])} />
      {#if switches}
        <button class={['slot-names-switch', { 'is-on': val(enable) === 1 }]} role="switch" aria-checked={val(enable) === 1} aria-label="{kind} on" onclick={() => set(enable)(1 - val(enable))}>
          {val(enable) === 1 ? 'On' : 'Off'}
        </button>
      {/if}
    </div>
  {/each}
  <button class="slot-names-read" disabled={readNames.disabled} title={readNames.why} onclick={() => readNames.press()}>
    {readNames.reading ? `Cancel ${app.namesProgress}/${SLOT_COUNT}` : 'Read names'}
  </button>
</div>

<style>
  .slot-names {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
  }

  .slot-names-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .slot-names-label {
    min-width: 9ch;
    font-family: var(--font-print);
    font-size: 9.5px;
    letter-spacing: 0.06em;
    color: var(--kiwi-print);
    text-align: right;
    text-transform: uppercase;
  }

  .slot-names-switch,
  .slot-names-read {
    padding: 4px 8px;
    border-radius: 1px;
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .slot-names-switch {
    width: 6ch;
    box-sizing: content-box;
  }

  .slot-names-switch.is-on {
    box-shadow: 0 0 6px 1px var(--kiwi-led-on);
  }
</style>
