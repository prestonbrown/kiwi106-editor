<script lang="ts">
  import { NAME_LENGTH, PATTERN_SECTIONS } from '../../protocol/sequence';
  import { app } from '../../state.svelte';
  import { editor } from '../../seq/editor.svelte';
  import * as globals from '../globalValues.svelte';
  import { toggle, val } from '../patchValues.svelte';
  import { newGesture } from '../modern/history';
  import SlotKeys from './SlotKeys.svelte';

  const p = $derived(editor.pattern);
  const MIN = 2;

  /** The value the drag began with is painted on the rest. */
  let painting: boolean | null = null;
  let gesture = 0;
  const paint = (i: number, on: boolean) => p.sections[i] !== on && editor.editPattern({ sections: p.sections.with(i, on) }, gesture);
  function over(e: PointerEvent) {
    if (painting === null) return;
    const i = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-section]')?.dataset.section;
    if (i !== undefined) paint(+i, painting);
  }
</script>

<svelte:window onpointerup={() => (painting = null)} onpointercancel={() => (painting = null)} onpointermove={over} />

<div class="seq-tools">
  <SlotKeys kind="pattern" />
  <label class="seq-group"><span>NAME</span><input class="seq-name" maxlength={NAME_LENGTH} size="20" value={p.name} onchange={(e) => editor.editPattern({ name: e.currentTarget.value })} /></label>
  <div class="seq-group">
    <span>LENGTH</span>
    <div class="seq-keys-row">
      <output class="seq-led">{p.length}</output>
      <button class="seq-key is-blue" aria-label="Shorter pattern" disabled={p.length <= MIN} onclick={() => editor.editPattern({ length: p.length - 1 })}>−</button>
      <button class="seq-key is-blue" aria-label="Longer pattern" disabled={p.length >= PATTERN_SECTIONS} onclick={() => editor.editPattern({ length: p.length + 1 })}>+</button>
    </div>
  </div>
</div>
<div class="seq-sections" role="group" aria-label="Pattern steps">
  {#each p.sections as on, i (i)}
    <button
      class={['seq-section', { 'is-blue': Math.floor(i / 4) % 2 === 0, 'is-on': on, 'is-out': i >= p.length, 'is-beat': i % 4 === 0 }]}
      data-section={i}
      aria-pressed={on}
      aria-label="Step {i + 1}"
      onpointerdown={(e) => { if (e.button) return; e.currentTarget.releasePointerCapture(e.pointerId); gesture = newGesture(); painting = !on; paint(i, !on); }}
      onclick={(e) => { if (e.detail) return; gesture = newGesture(); paint(i, !on); }}
    >{i + 1}<span class="seq-section-led"></span></button>
  {/each}
</div>
<div class="seq-tools">
  <div class="seq-group">
    <span>PATTERN</span>
    <div class="seq-keys-row"><button class={['seq-key is-orange', { 'is-on': val('patternEnable') === 1 }]} aria-pressed={val('patternEnable') === 1} disabled={!app.client} onclick={toggle('patternEnable')}>{val('patternEnable') ? 'ON' : 'OFF'}</button></div>
  </div>
  <label class="seq-group seq-depth">
    <span>DEPTH {Math.round((globals.val('patternLevel') / globals.max('patternLevel')) * 100)}%</span>
    <input type="range" min="0" max={globals.max('patternLevel')} value={globals.val('patternLevel')} disabled={!app.globalsLoaded} oninput={(e) => globals.set('patternLevel')(+e.currentTarget.value)} />
  </label>
  <div class="seq-group">
    <span>CHOPS</span>
    <div class="seq-keys-row">
      {#each [['patternVcf', 'FILTER'], ['patternVca', 'VOLUME']] as [id, text] (id)}
        <button class={['seq-key is-blue', { 'is-on': globals.val(id) === 1 }]} aria-pressed={globals.val(id) === 1} disabled={!app.globalsLoaded} onclick={globals.toggle(id)}>{text}</button>
      {/each}
    </div>
  </div>
  <div class="seq-group">
    <span>RATE FROM</span>
    <div class="seq-keys-row">
      {#each ['ARP', 'SEQ'] as text, i (text)}
        <button class={['seq-key is-blue', { 'is-on': globals.val('patternClock') === i }]} aria-pressed={globals.val('patternClock') === i} disabled={!app.globalsLoaded} onclick={() => globals.set('patternClock')(i)}>{text}</button>
      {/each}
    </div>
  </div>
  <p class="seq-note-line">Depth, chops and rate are the same for every sound.{#if val('patternEnable') && !globals.val('patternVcf') && !globals.val('patternVca')} Turn on FILTER or VOLUME to hear the pattern.{/if}</p>
</div>

<style>
  .seq-sections {
    display: grid;
    grid-template-columns: repeat(16, minmax(0, 1fr));
    gap: 4px;
    margin: 10px 0;
    touch-action: none;
  }

  .seq-section {
    display: grid;
    justify-items: center;
    align-content: space-between;
    min-height: 58px;
    padding: 7px 0 12px;
    border-radius: 2px;
    font: 700 12px/1 var(--font-print);
  }

  .seq-section.is-beat:not(:first-child) {
    margin-left: 5px;
  }

  .seq-section.is-out {
    opacity: 0.32;
  }

  .seq-section-led {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--kiwi-led-off);
    box-shadow: 0 0 0 1.5px rgb(0 0 0 / 0.45);
  }

  .is-on .seq-section-led {
    background: var(--kiwi-led-on);
    box-shadow: 0 0 0 1.5px rgb(0 0 0 / 0.45), 0 0 8px 1px var(--kiwi-led-on);
  }

  .seq-depth input {
    width: 180px;
    height: 34px;
    margin: 0;
    accent-color: var(--kiwi-btn-orange);
  }

  @media (max-width: 700px) {
    .seq-sections {
      grid-template-columns: repeat(8, minmax(0, 1fr));
    }

    .seq-section.is-beat:not(:first-child) {
      margin-left: 0;
    }
  }
</style>
