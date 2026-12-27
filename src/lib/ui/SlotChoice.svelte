<script lang="ts">
  import { type SlotKind, SLOT_PARAM, slotText } from '../midi/slotNames';
  import { SLOT_COUNT } from '../protocol/sequence';
  import { app } from '../state.svelte';
  import { val } from './patchValues.svelte';
  import SlotReadout from './SlotReadout.svelte';

  // The sound's pattern or sequence as number and name, in that kind's color.
  interface Props {
    kind: SlotKind;
    /** Differs from the loaded sound. */
    changed?: boolean;
    onchange: (value: number) => void;
  }
  let { kind, changed = false, onchange }: Props = $props();

  const id = $derived(SLOT_PARAM[kind]);
  const options = $derived(Array.from({ length: SLOT_COUNT + 1 }, (_, slot) => slotText(kind, slot, app.storedNames[kind])));
</script>

<div class="slot-choice slot-choice-{kind}">
  <SlotReadout label={kind} param={id} {changed} value={val(id)} {options} {onchange} />
</div>

<style>
  .slot-choice {
    display: contents;
  }

  .slot-choice-pattern {
    --slot-readout-ink: var(--kiwi-readout-pattern);
  }

  .slot-choice-sequence {
    --slot-readout-ink: var(--kiwi-readout-sequence);
  }
</style>
