<script lang="ts">
  import { PATCH_COUNT, patchLocation } from '../../protocol/patch';
  import { app } from '../../state.svelte';
  import { layout } from '../layout.svelte';
  import Nameplate from '../panel/Nameplate.svelte';
  import { WriteKey } from '../panel/writeKey.svelte';
  import { typesText } from '../typesText';
  import { parsePatchNumber } from './entry';
  import FindSetting from './FindSetting.svelte';
  import { session } from './session.svelte';

  const writeKey = new WriteKey();
  let find: FindSetting;

  const numbered = (index: number | null) => {
    const l = index === null ? null : patchLocation(index);
    return l ? `${l.group}-${l.bank}-${l.patch}` : '';
  };
  /** While Write waits for its second press, the place it stores to. */
  const number = $derived(numbered(writeKey.armed ? writeKey.target : app.currentIndex));
  const elsewhere = $derived(writeKey.armed && writeKey.target !== app.currentIndex);

  const load = (index: number) => app.loadPatch(index).catch((e) => app.fail(e));
  const step = (by: number) => {
    const next = (((writeKey.target ?? app.currentIndex) ?? (by > 0 ? -1 : 0)) + by + PATCH_COUNT) % PATCH_COUNT;
    if (writeKey.armed) writeKey.aim(next);
    else void load(next);
  };

  function typed(e: Event & { currentTarget: HTMLInputElement }) {
    const index = parsePatchNumber(e.currentTarget.value);
    const field = e.currentTarget;
    if (index === null) field.value = number;
    else if (writeKey.armed) writeKey.aim(index);
    // Loaded or not, the display then shows the patch that Write stores to.
    else void load(index).finally(() => (field.value = number));
  }

  function shortcut(e: KeyboardEvent) {
    // A value box with nothing half typed in it leaves undo to the sound.
    const typing = typesText(e.target) && !(e.target as Element).matches('.mv-value:not([data-typing])');
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const history = mod && (k === 'y' || k === 'z');
    if (mod && k === 'k') find.start();
    else if (typing || (typesText(e.target) && !history)) return;
    else if (k === '/' && !mod) find.start();
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) session.redo();
    else if (mod && k === 'z') session.undo();
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={shortcut} />

{#snippet icon(d: string)}<svg class="mv-icon mv-icon-bar" viewBox="0 0 16 12" aria-hidden="true"><path {d} /></svg>{/snippet}

<div class="mv-bar">
  <div class="mv-bar-group">
    <button class="mv-btn" disabled={!session.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" onclick={() => session.undo()}>{@render icon('M6 1 L2 4.5 L6 8 M2 4.5 H10 A3.3 3.3 0 0 1 10 11 H7')}</button>
    <button class="mv-btn" disabled={!session.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onclick={() => session.redo()}>{@render icon('M10 1 L14 4.5 L10 8 M14 4.5 H6 A3.3 3.3 0 0 0 6 11 H9')}</button>
  </div>
  <div class="mv-bar-group" role="group" aria-label="Compare">
    {#each ['a', 'b'] as const as s (s)}
      <button class={['mv-btn mv-btn-side', { 'is-on': session.side === s }]} aria-pressed={session.side === s} title={s === 'a' ? 'Side A' : 'Side B: starts as the sound as loaded'} onclick={() => session.compare(s)}>{s.toUpperCase()}</button>
    {/each}
    <button class="mv-btn" aria-label="Copy to {session.side === 'a' ? 'B' : 'A'}" title="Make side {session.side === 'a' ? 'B' : 'A'} the same as this one" onclick={() => session.copyAcross()}>{session.side === 'a' ? 'A→B' : 'B→A'}</button>
  </div>
  <div class="mv-bar-group mv-patch" role="group" aria-label="Patch">
    <button class="mv-btn" aria-label="Previous patch" title="Previous patch" disabled={!app.client || app.jobRunning} onclick={() => step(-1)}>◀</button>
    <div class={['mv-display', { 'is-target': writeKey.armed }]}>
      <input class="mv-number" type="text" inputmode="numeric" enterkeyhint="go" aria-label="Patch number: group, bank, patch" title="Group, bank, patch: type 123" placeholder="–" value={number} disabled={!app.client || app.jobRunning} onfocus={(e) => (writeKey.hold(), e.currentTarget.select())} onchange={typed} />
      <Nameplate bare />
    </div>
    <button class="mv-btn" aria-label="Next patch" title="Next patch" disabled={!app.client || app.jobRunning} onclick={() => step(1)}>▶</button>
    <button class="mv-btn" title="Reload the sound from the synth" disabled={!app.client || app.jobRunning} onclick={() => app.loadEditBuffer().catch((e) => app.fail(e))}>Manual</button>
    <button class={['mv-btn mv-btn-write', { 'is-armed': writeKey.armed, 'mv-btn-lit': app.dirty }]} disabled={!app.client || app.loading > 0} title="Press twice to store. In between, choose another number to store there" onclick={() => writeKey.press()}>{writeKey.armed ? 'Again' : 'Write'}</button>
    {#if writeKey.armed}
      <span class="mv-write-note" role="status">{writeKey.target === null ? 'Choose a number' : elsewhere ? (writeKey.replaces ? `replaces ${writeKey.replaces}` : `store in ${number}`) : ''}</span>
      <button class="mv-btn mv-btn-quiet" onclick={() => writeKey.cancel()}>Cancel</button>
    {/if}
  </div>
  <FindSetting bind:this={find} />
  <button class={['mv-btn mv-only-fine', { 'is-on': layout.keys }]} aria-pressed={layout.keys} title="Keys to play the sound" onclick={() => layout.toggleKeys()}>Keys</button>
</div>
