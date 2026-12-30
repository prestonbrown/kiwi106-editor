<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tick } from 'svelte';
  import { patchLocation } from '../../protocol/patch';
  import { app } from '../../state.svelte';
  import { Confirm } from '../confirm.svelte';
  import { libraryJob } from '../libraryJob.svelte';
  import { tablet } from '../tablet.svelte';
  import { WriteAll } from '../writeAll.svelte';
  import type { Desk } from './desk.svelte';
  import { SYNTH } from './picking';

  // What can be done with the chosen patches, and with the changes not yet on the synth.
  interface Props {
    desk: Desk;
    onexport: () => void;
    /** The search field, beside two charts. */
    find?: Snippet;
  }
  let { desk, onexport, find }: Props = $props();

  const library = app.library;
  const writeAll = new WriteAll();
  const store = new Confirm();
  const discard = new Confirm();
  // STORE SOUND is armed for one slot.
  $effect(() => {
    void desk.single;
    store.disarm();
  });
  const count = $derived(desk.picked.ids.size);
  const changes = $derived(library.changes.size);
  const busy = $derived(!!libraryJob.doing || app.synthBusy);
  const fromFile = $derived(desk.picked.source !== SYNTH);
  /** The chart across from the file the chosen patches are in, if it shows the synth. */
  const across = $derived(fromFile && !desk.files[1 - desk.picked.source] ? desk.groups[1 - desk.picked.source] : null);
  const stored = $derived((app.rev, store.armed(app.editBuffer)));
  const exportable = $derived([...desk.picked.ids].some((index) => desk.at({ source: desk.picked.source, index })));

  async function choose(mode: 'swap' | 'copy') {
    desk.choosing = !(desk.choosing && desk.mode === mode);
    desk.mode = mode;
    if (!desk.choosing) return;
    // The arrow keys then go on from the chosen patch.
    await tick();
    document.querySelector<HTMLElement>('.library-slot.is-selected')?.focus();
  }

  async function write() {
    const writes = writeAll.press();
    if (writes) await library.write(writes, libraryJob);
  }

  async function storeHere(index: number) {
    if (!store.press(app.editBuffer)) return;
    try {
      await app.storeEditBuffer(index);
    } catch (e) {
      app.fail(e);
    }
  }
</script>

<div class="library-bar">
  {@render find?.()}
  {#if count}
    <span class="library-bar-count">{count} selected</span>
    {#if desk.query && desk.single !== null}
      {const group = $derived(patchLocation(desk.single).group)}
      <button class="library-key" onclick={() => desk.show(desk.synthSide, group - 1)}>SHOW IN GROUP {group}</button>
    {/if}
    {#if across !== null}
      <button class="library-key is-on" disabled={busy} onclick={() => desk.copyToGroup(across)}>COPY TO GROUP {across + 1}</button>
    {:else if !fromFile}
      <button class={['library-key', { 'is-on': desk.mode === 'swap' }]} aria-pressed={desk.mode === 'swap'} disabled={busy} onclick={() => choose('swap')}>SWAP</button>
      <button class={['library-key', { 'is-on': desk.mode === 'copy' }]} aria-pressed={desk.mode === 'copy'} disabled={busy} onclick={() => choose('copy')}>COPY</button>
    {/if}
    <button class="library-key" disabled={!exportable} onclick={onexport}>EXPORT</button>
    {#if (desk.two || tablet.current) && desk.single !== null}
      <button class={['library-key', { 'is-on': stored }]} disabled={!app.client || busy} title="Store the current sound in the selected slot. Press twice." onclick={() => storeHere(desk.single!)}>{stored ? 'AGAIN' : 'STORE SOUND'}</button>
    {/if}
    <span class="library-bar-note" role="status">
      {#if desk.choosing}Choose a slot
      {:else if desk.query}Click to play it. Drag it onto a group key to place it.
      {:else if fromFile}{across === null ? '' : 'or drag across'}
      {:else}Drop on a slot, in any group.{desk.mode === 'swap' ? ' The patches there come back here.' : ''}
      {/if}
    </span>
  {/if}
  {#if changes || library.canUndo}
    <!-- One piece, so that it wraps as a whole and stays on the right. -->
    <span class="library-bar-tail">
      <span class="library-bar-changes" role="status">
        {#if writeAll.armed}Replaces {changes} {changes === 1 ? 'patch' : 'patches'} in {writeAll.groups.length === 1 ? 'group' : 'groups'} {writeAll.groups.join(', ')}
        {:else}{changes} {changes === 1 ? 'change' : 'changes'}, not on the synth{/if}
      </span>
      <button class="library-key" disabled={busy || !library.canUndo} title="Undo (Ctrl+Z)" onclick={() => library.undo()}>UNDO</button>
      <button class="library-key" disabled={busy || !changes} onclick={() => discard.press(library.changes) && library.discard()}>{discard.armed(library.changes) ? 'DISCARD ALL?' : 'DISCARD'}</button>
      <button class="library-key is-write" disabled={!app.client || busy || !changes} title={app.client ? undefined : 'Connect the Kiwi-106 to write'} onclick={write}>{writeAll.armed ? 'PRESS AGAIN' : `WRITE ${changes}`}</button>
    </span>
  {/if}
</div>

<style>
  .library-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 2px 8px 14px;
    padding: 9px 12px;
    border-radius: 6px;
    background: var(--mv-tint);
    box-shadow:
      inset 0 1px 0 var(--mv-shade),
      0 1px 0 var(--mv-lift);
    font-size: 12px;
    font-weight: 600;
    color: var(--kiwi-print);
  }

  .library-bar-count {
    white-space: nowrap;
  }

  .library-bar-note {
    color: var(--kiwi-print-dim);
    font-weight: 500;
  }

  .library-bar-tail {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-left: auto;
  }

  .library-bar-changes {
    color: var(--kiwi-ink-page2);
    white-space: nowrap;
  }

  .library-key {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    padding: 8px 13px;
    background: var(--mv-key-face);
    box-shadow: var(--mv-key-shadow);
    color: var(--kiwi-print);
  }

  .library-key.is-on {
    background: var(--kiwi-btn-orange);
    color: var(--mv-key-ink);
  }

  .library-key.is-write {
    background: var(--kiwi-btn-white);
    color: var(--mv-key-ink);
  }

  :global(.panel-shell-touch) .library-bar {
    gap: 8px;
    margin: 0 0 8px;
    padding: 6px 8px;
    font-size: 13px;
  }

  /* Over the foot of the screen, so that choosing a patch moves nothing under the finger. A bar that holds
     the search field stays in its place: a keyboard would cover it. */
  :global(.panel-shell-touch) .library-bar:not(:has(.library-find)) {
    position: fixed;
    z-index: var(--z-header);
    inset: auto 12px calc(8px + env(safe-area-inset-bottom)) 12px;
    margin: 0;
    background: var(--mv-chrome);
    box-shadow:
      inset 0 1px 0 var(--mv-edge),
      0 8px 24px var(--mv-drop);
  }

  :global(.panel-shell-touch) .library-key {
    min-height: var(--panel-touch);
    min-width: var(--panel-touch);
    font-size: 12px;
  }

  :global(.panel-shell-touch) .library-bar-tail {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
