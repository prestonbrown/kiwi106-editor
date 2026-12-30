<script lang="ts">
  import { app } from '../../state.svelte';
  import Keyboard from '../panel/Keyboard.svelte';
  import { keyRange } from './keyRange';

  // The synth's keys along the bottom of the window: all 61, or the octaves that fit with keys to move along.
  const MIN_WHITE = matchMedia('(pointer: coarse)').matches ? 44 : 24;
  let width = $state(0);
  /** Starts an octave up, so a short range is around middle C. */
  let octave = $state(1);
  const range = $derived(keyRange(width, MIN_WHITE, octave));
</script>

<!-- U+FE0E after each arrow: iPadOS draws it as an emoji without. -->
<div class="mv-keys">
  {#if range.below + range.above > 0}
    <button class="mv-btn mv-keys-move" aria-label="Octave down" title="Octave down" disabled={range.below === 0} onclick={() => (octave = range.below - 1)}>◀︎</button>
  {/if}
  <div class="mv-keys-bed" bind:clientWidth={width}>
    <Keyboard marks lowNote={range.lowNote} keys={range.keys} noteOn={(n) => app.noteOn(n)} noteOff={(n) => app.noteOff(n)} />
  </div>
  {#if range.below + range.above > 0}
    <button class="mv-btn mv-keys-move" aria-label="Octave up" title="Octave up" disabled={range.above === 0} onclick={() => (octave = range.below + 1)}>▶︎</button>
  {/if}
</div>
