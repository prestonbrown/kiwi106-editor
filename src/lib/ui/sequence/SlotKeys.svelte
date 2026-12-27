<script lang="ts">
  import type { SlotKind } from '../../midi/slotNames';
  import { SLOT_COUNT } from '../../protocol/sequence';
  import { app } from '../../state.svelte';
  import { editor } from '../../seq/editor.svelte';
  import { Confirm } from '../confirm.svelte';

  // The eight stored slots: a press opens one, or stores in it after STORE.
  let { kind }: { kind: SlotKind } = $props();

  const confirm = new Confirm();
  let storing = $state(false);
  const current = $derived(kind === 'sequence' ? editor.slot : editor.patternSlot);
  const dirty = $derived(kind === 'sequence' ? editor.dirty : editor.patternDirty);
  const names = $derived(app.storedNames[kind]);
  const off = $derived(!app.client || editor.busy || app.jobRunning);
  const armed = $derived(Array.from({ length: SLOT_COUNT }, (_, i) => confirm.armed(i)).indexOf(true));
  const title = (slot: number) => names[slot]?.trim() || (names[slot] === null ? '' : 'No name');
  const hint = $derived.by(() => {
    if (storing) return armed < 0 ? 'Store in which slot?' : `Press ${armed + 1} again to replace ${names[armed]?.trim() || 'what it holds'}.`;
    if (armed >= 0) return `Press ${armed + 1} again to drop the changes.`;
    return dirty ? 'Changed, not stored' : '';
  });

  async function press(slot: number) {
    if (!storing) {
      if (dirty && !confirm.press(slot)) return;
      confirm.disarm();
      await editor.open(kind, slot);
      return;
    }
    // Its own slot is the one meant; another may hold something to keep, whatever its name.
    if (slot !== current && !confirm.press(slot)) return;
    confirm.disarm();
    storing = false;
    if (await editor.store(kind, slot)) editor.message = `Stored in slot ${slot + 1}.`;
  }
</script>

<div class="seq-slots" role="group" aria-label="{kind} slots">
  <div class="seq-slot-keys">
    {#each { length: SLOT_COUNT }, slot (slot)}
      <button
        class={['seq-slot', storing ? 'is-orange' : 'is-blue', { 'is-current': current === slot, 'is-armed': confirm.armed(slot) }]}
        aria-pressed={current === slot}
        aria-label="{storing ? 'Store in' : 'Open'} slot {slot + 1}{title(slot) && `: ${title(slot)}`}"
        title={title(slot)}
        disabled={off}
        onclick={() => press(slot)}
      ><b>{slot + 1}</b><span class="seq-slot-name">{title(slot)}</span></button>
    {/each}
    <button class={['seq-slot-store', { 'is-orange': dirty || storing }]} disabled={off} onclick={() => (confirm.disarm(), (storing = !storing))}>{storing ? 'CANCEL' : 'STORE'}</button>
  </div>
  <span class="seq-slot-hint" role="status">{hint}</span>
</div>

<style>
  .seq-slots {
    display: grid;
    gap: 4px;
    flex: 1 1 560px;
    min-width: 0;
  }

  .seq-slot-keys {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr)) auto;
    gap: 3px;
  }

  .seq-slot {
    display: grid;
    gap: 1px;
    min-width: 0;
    min-height: 42px;
    padding: 4px 4px 7px;
    border-radius: 2px;
    font: 10px/1.1 var(--font-print);
  }

  .seq-slot b {
    font-size: 13px;
  }

  .seq-slot-name {
    min-height: 1.1em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .seq-slot.is-current {
    outline: 2px solid var(--kiwi-lit);
    outline-offset: -2px;
  }

  .seq-slot.is-armed {
    outline: 3px solid var(--kiwi-led-on);
    outline-offset: -3px;
  }

  .seq-slot-store {
    min-width: 78px;
    margin-left: 6px;
    border-radius: 2px;
    font: 700 11px/1 var(--font-print);
    letter-spacing: 0.04em;
  }

  .seq-slot-hint {
    min-height: 1.3em;
    font: 11px/1.3 var(--font-print);
    color: var(--kiwi-ink-orange);
  }

  @media (max-width: 700px) {
    .seq-slots {
      flex-basis: 100%;
    }

    .seq-slot-keys {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .seq-slot-store {
      grid-column: 1 / -1;
      min-height: 44px;
      margin: 0;
    }
  }
</style>
