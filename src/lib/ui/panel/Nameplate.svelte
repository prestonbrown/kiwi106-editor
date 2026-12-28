<script lang="ts">
  import { getPatchName } from '../../protocol/patch';
  import { app } from '../../state.svelte';
  import { layout } from '../layout.svelte';
  import Led from './Led.svelte';

  interface Props {
    /** Without a frame of its own, to sit in a wider display and take the width left there. */
    bare?: boolean;
  }
  let { bare = false }: Props = $props();

  // The patch name in red LED text, editable, with a light for unsaved changes.
  const name = $derived((app.rev, getPatchName(app.editBuffer)));

  function rename(field: HTMLInputElement): void {
    app.setPatchName(field.value);
    // The name as the synth can show it, also when that is the name it had.
    field.value = getPatchName(app.editBuffer);
  }
</script>

<!-- The overlay's class is repeated here: the folded layouts show the name outside the panel. -->
<div class={['nameplate', { 'is-jupiter': layout.jupiter, 'is-bare': bare }]}>
  <input class="nameplate-text kp-lcd" type="text" maxlength="20" value={name} aria-label="Patch name" spellcheck="false" onchange={(e) => rename(e.currentTarget)} />
  <span class={['nameplate-edited', { 'is-on': app.dirty }]}><Led on={app.dirty} /> EDITED</span>
</div>

<style>
  .nameplate {
    --nameplate-size: 21px;
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .nameplate.is-bare {
    --nameplate-size: 16px;
    flex: 1;
    gap: 8px;
    min-width: 0;
  }

  .nameplate-text {
    font-size: var(--nameplate-size);
    width: 14.5em;
  }

  .is-bare .nameplate-text {
    flex: 1;
    min-width: 0;
    padding: 0 4px;
    background: none;
    border: none;
    box-shadow: none;
  }

  .nameplate-edited {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 9px;
    letter-spacing: 0.08em;
    opacity: 0.5;
  }

  .nameplate-edited.is-on {
    opacity: 1;
  }

  @media (pointer: coarse) {
    .nameplate-text {
      min-height: 44px;
    }
  }

  /* A finger-high display has room for the light over its name. */
  @media (pointer: coarse) and (max-width: 900px) {
    .is-bare .nameplate-edited {
      flex-direction: column;
      gap: 3px;
    }
  }
</style>
