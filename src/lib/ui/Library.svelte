<script lang="ts">
  import { app } from '../state.svelte';
  import { getPatchName, PATCH_COUNT, patchDigits, patchLocation, patchNumber, PATCHES_PER_GROUP } from '../protocol/patch';
  import { getSequenceName } from '../protocol/sequence';
  import { parseJunoSyx } from '../protocol/juno106';
  import { buildSyx, parseSyx } from '../protocol/syxfile';
  import { parseVyzex } from '../protocol/vyzex';
  import BackupRestore from './BackupRestore.svelte';
  import { backupJob } from './backup.svelte';
  import { Confirm } from './confirm.svelte';
  import { saveFile } from './download';
  import { tablet } from './tablet.svelte';
  import { Desk } from './library/desk.svelte';
  import { PatchDrag } from './library/drag.svelte';
  import LibraryBar from './library/LibraryBar.svelte';
  import LibraryChart from './library/LibraryChart.svelte';
  import LibrarySlot from './library/LibrarySlot.svelte';
  import { type Spot, SYNTH } from './library/picking';
  import OptionKeys from './panel/OptionKeys.svelte';
  import PanelBoard from './panel/PanelBoard.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import PanelShell from './panel/PanelShell.svelte';
  import SevenSeg from './panel/SevenSeg.svelte';
  import { libraryJob } from './libraryJob.svelte';
  import { typesText } from './typesText';

  const GROUPS = ['1', '2', '3', '4', '5', '6', '7', '8'];
  /** Slots named under the pointer in a drag; the rest are counted. */
  const DRAG_NAMED = 6;

  const library = app.library;
  const desk = new Desk();
  const drag = new PatchDrag(desk);
  /** What the last import or export did, shown until the next job. */
  let imported = $state('');
  const store = new Confirm();
  /** WRITE is armed for the sound on screen when it was pressed. */
  const armedStore = $derived((app.rev, store.armed(app.editBuffer)));
  $effect(() => {
    void desk.single;
    store.disarm();
  });
  let fileInput: HTMLInputElement;
  let backupInput: HTMLInputElement;
  let openInput: HTMLInputElement;
  let findField = $state<HTMLInputElement>();
  /** The side that OPEN FILE was pressed on. */
  let opening = 0;

  const known = $derived(library.patches.filter(Boolean).length);
  const findable = $derived(Array.from({ length: PATCH_COUNT }, (_, i) => library.at(i)).filter(Boolean).length);
  const held = $derived(library.patches.some(Boolean) || library.changes.size > 0);
  /** Not as a drag begins: the slots would move away from under the pointer. */
  const showBar = $derived(desk.two || (desk.picked.ids.size > 0 && !drag.first) || library.changes.size > 0 || library.canUndo);
  const dragged = $derived([...desk.picked.ids].sort((a, b) => a - b));
  const order = (first: number) => Array.from({ length: PATCHES_PER_GROUP }, (_, i) => first + i);

  async function readRange(from: number, to: number) {
    imported = '';
    await library.read(Array.from({ length: to - from }, (_, i) => from + i), libraryJob);
  }

  /** Loads and plays a patch that was clicked, unless the click was for choosing. */
  async function pick(spot: Spot, e: MouseEvent) {
    if (!drag.clicked()) return;
    store.disarm();
    const listed = desk.query ? desk.matches : order(spot.index - (spot.index % PATCHES_PER_GROUP));
    if (!desk.click(spot, e, listed)) return;
    const { source, index } = spot;
    const p = desk.at(spot);
    try {
      if (source !== SYNTH) {
        if (p) await app.auditionPatch(p, null);
      } else if (library.changes.has(index)) await app.auditionPatch(p!, null);
      else if (app.client) await app.loadPatch(index);
      else if (p) await app.auditionPatch(p, index);
    } catch (err) {
      app.fail(err);
    }
  }

  async function storeHere(index: number) {
    if (!store.press(app.editBuffer)) return;
    try {
      await app.storeEditBuffer(index);
    } catch (e) {
      app.fail(e);
    }
  }

  const parse = async (file: File, group: number) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return parseVyzex(bytes, group) ?? parseJunoSyx(bytes, group) ?? parseSyx(bytes);
  };

  async function importFile(file: File) {
    imported = '';
    app.error = '';
    const parsed = await parse(file, desk.group);
    const placed = new Map<number, Uint8Array>();
    let single: Uint8Array | null = null;
    for (const p of parsed.patches) {
      if (p.index === null) single = p.data;
      else placed.set(p.index, p.data);
    }
    library.add(placed);
    const { sequence } = parsed;
    app.note(`Imported ${file.name}: ${placed.size} patches into the library${single ? ', 1 edit-buffer patch' : ''}${sequence ? ', 1 sequence' : ''}${parsed.skipped ? `, ${parsed.skipped} other messages ignored` : ''}`);
    const loaded: string[] = [];
    try {
      // The sequence goes first: a patch that starts the sequencer plays whatever is loaded.
      if (sequence) {
        libraryJob.start('Loading sequence');
        // The rest of the file belongs with its sequence.
        if (!(await app.loadSequence(sequence))) return;
        loaded.push(`sequence ${getSequenceName(sequence)}`);
      }
      if (single) {
        await app.auditionPatch(single, null);
        loaded.push(`patch ${getPatchName(single)}`);
      }
      if (placed.size) loaded.push(`${placed.size} patches to write`);
      const skipped = parsed.skipped ? `. ${parsed.skipped} messages skipped` : '';
      imported = (loaded.length ? `Loaded ${loaded.join(', ')}` : 'Nothing for the Kiwi-106 in that file') + skipped;
    } catch (e) {
      app.fail(e);
    } finally {
      libraryJob.end();
    }
  }

  /** Shows a file on one side, to take patches from. */
  async function openFile(file: File, side: number) {
    imported = '';
    const parsed = await parse(file, 0);
    const patches: (Uint8Array | null)[] = Array(PATCH_COUNT).fill(null);
    for (const p of parsed.patches) patches[p.index ?? 0] ??= p.data;
    if (parsed.patches.length) desk.openFile(side, { name: file.name, patches });
    else imported = 'No patches in that file';
  }

  function exportSlots(slots: readonly number[], name: string, source = SYNTH) {
    const entries = [];
    for (const index of slots) {
      const data = desk.at({ source, index });
      if (data) entries.push({ index, data });
    }
    if (!entries.length) return;
    saveFile(buildSyx(entries), app.demo ? name.replace('Kiwi-106', 'Kiwi-106 demo') : name).then(
      (where) => (imported = where),
      (e) => app.fail(e),
    );
  }

  /** Arrow keys move among the slots, and with Shift choose them. */
  function arrows(e: KeyboardEvent) {
    const from = (e.target as Element).closest<HTMLElement>('.library-slot');
    const list = from?.closest<HTMLElement>('[data-list]');
    if (!from || !list) return;
    // A chart is filled down its banks, the results across their columns.
    const across = Number(list.dataset.across);
    const down = list.classList.contains('library-results');
    const by = { ArrowUp: down ? -4 : -1, ArrowDown: down ? 4 : 1, ArrowLeft: down ? -1 : -across, ArrowRight: down ? 1 : across }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const slots = [...list.querySelectorAll<HTMLElement>('.library-slot')];
    const to = slots[slots.indexOf(from) + by];
    if (!to) return;
    to.focus();
    if (!e.shiftKey) return;
    const source = Number(from.dataset.source);
    const listed = slots.map((s) => Number(s.dataset.slot));
    if (!desk.has({ source, index: Number(from.dataset.slot) })) desk.pickOne({ source, index: Number(from.dataset.slot) });
    desk.stretch({ source, index: Number(to.dataset.slot) }, listed);
  }

  function keys(e: KeyboardEvent) {
    drag.alt(e.altKey);
    if (drag.at && e.key === 'Alt') e.preventDefault();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'f') {
      e.preventDefault();
      findField?.focus();
    } else if (mod && k === 'z' && !e.shiftKey && !typesText(e.target) && !app.synthBusy) {
      e.preventDefault();
      library.undo();
    } else if (e.key === 'Escape') {
      if (drag.at) drag.cancel();
      else if (desk.choosing) desk.choosing = false;
      else if (desk.query) desk.query = '';
      else desk.clear();
    } else arrows(e);
  }
</script>

<svelte:window
  bind:innerWidth={desk.width}
  onkeydown={keys}
  onkeyup={(e) => drag.alt(e.altKey)}
  onpointermove={(e) => drag.move(e)}
  onpointerup={(e) => drag.up(e)}
  onpointercancel={() => drag.cancel()}
/>

{#snippet find()}
  <label class={['library-find', { 'is-narrow': desk.two }]}>
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="6" cy="6" r="4.4" /><path d="M9.4 9.4 13 13" /></svg>
    <input type="search" bind:this={findField} bind:value={desk.query} placeholder={desk.two ? 'Find a patch' : 'Find a patch in all 8 groups'} aria-label="Find a patch" />
    {#if desk.query}<span class="library-find-count" role="status">{desk.matches.length} found</span>{/if}
  </label>
{/snippet}

<PanelShell designWidth={1500} flows>
  {#snippet strip()}
    <span class="kp-strip-legend">PATCH LIBRARY · {known} OF {PATCH_COUNT} READ</span>
    <span class="kp-strip-spacer"></span>
    {#if backupJob.doing}
      <span class="kp-strip-legend">{backupJob.doing.toUpperCase()} {Math.round(backupJob.progress * 100)}%</span>
      <span class="library-meter"><span class="library-meter-fill" style:width="{backupJob.progress * 100}%"></span></span>
      <button class="kp-strip-key" onclick={() => backupJob.cancel()}>CANCEL</button>
    {:else if libraryJob.doing}
      <span class="kp-strip-legend">{libraryJob.doing.toUpperCase()} {Math.round(libraryJob.progress * 100)}%</span>
      <span class="library-meter"><span class="library-meter-fill" style:width="{libraryJob.progress * 100}%"></span></span>
      <button class="kp-strip-key" onclick={() => libraryJob.stop()}>STOP</button>
    {:else}
      {#if imported}<span class="kp-strip-legend" role="status">{imported}</span>{/if}
      <button class="kp-strip-key" disabled={!backupJob.canRun} onclick={() => ((imported = ''), backupJob.backUp())}>BACK UP</button>
      <button class="kp-strip-key" disabled={app.jobRunning} onclick={() => ((imported = ''), backupInput.click())}>RESTORE</button>
      <button class="kp-strip-key" disabled={!app.client || app.jobRunning} onclick={() => readRange(desk.group * PATCHES_PER_GROUP, (desk.group + 1) * PATCHES_PER_GROUP)}>READ GROUP {desk.group + 1}</button>
      <button class="kp-strip-key" disabled={!app.client || app.jobRunning} onclick={() => readRange(0, PATCH_COUNT)}>READ ALL</button>
      <button class="kp-strip-key" disabled={app.jobRunning} onclick={() => fileInput.click()}>IMPORT FILE</button>
      <button class="kp-strip-key" disabled={!held} onclick={() => exportSlots(order(desk.group * PATCHES_PER_GROUP), `Kiwi-106 group ${desk.group + 1}.syx`)}>EXPORT GROUP</button>
      <button class="kp-strip-key" disabled={!held} onclick={() => exportSlots(Array.from({ length: PATCH_COUNT }, (_, i) => i), 'Kiwi-106 library.syx')}>EXPORT ALL</button>
      {#if desk.fits}
        <button class={['kp-strip-key library-two-key', { 'is-on': desk.wantsTwo }]} aria-pressed={desk.wantsTwo} onclick={() => desk.toggleTwo()}>2 GROUPS</button>
      {/if}
    {/if}
    <input
      bind:this={fileInput}
      type="file"
      accept=".syx,.sqs,.sqc,application/octet-stream"
      hidden
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        if (f) importFile(f).catch((err) => app.fail(err));
        e.currentTarget.value = '';
      }}
    />
    <input
      bind:this={backupInput}
      type="file"
      accept=".syx,application/octet-stream"
      hidden
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        if (f) backupJob.open(f);
        e.currentTarget.value = '';
      }}
    />
    <input
      bind:this={openInput}
      type="file"
      accept=".syx,.sqs,.sqc,application/octet-stream"
      hidden
      onchange={(e) => {
        const f = e.currentTarget.files?.[0];
        if (f) openFile(f, opening).catch((err) => app.fail(err));
        e.currentTarget.value = '';
      }}
    />
  {/snippet}

  <PanelBoard>
    {#if !desk.two}
      <div class="library-head">
        <div class="library-groups">
          <OptionKeys label="GROUP" options={GROUPS} value={desk.group} onchange={(g) => desk.show(0, g)} width={40} ink="var(--kiwi-ink-page4)" />
          <!-- Where patches can be held, or dropped, to open a group. -->
          <div class="library-group-drops">
            {#each GROUPS as g, i (g)}<span data-group={i} data-side="0"></span>{/each}
          </div>
        </div>
        <div class="kp-group library-group-readout">
          <span class="kp-legend">GROUP</span>
          <SevenSeg text={String(desk.group + 1)} />
        </div>
        <span class="library-spacer"></span>
        <!-- On a tablet the bar stores the sound: nothing here may grow and move the chart under a finger. -->
        {#if desk.single !== null && !drag.first && !tablet.current}
          {const index = $derived(desk.single)}
          <div class="kp-group">
            <span class="kp-legend">SELECTED<br />BANK PATCH</span>
            <SevenSeg text={patchDigits(index) + (app.dirty ? '.' : '')} />
            <span class="kp-legend kp-tiny">GROUP {patchLocation(index).group}</span>
          </div>
          <PanelButton color="orange" led={armedStore} onclick={() => storeHere(index)} width={44} title="Store the current sound in the selected slot. Press twice.">
            {#snippet top()}WRITE{/snippet}
            {#snippet bottom()}<span class="kp-tiny" style:color="var(--kiwi-ink-page2)">{armedStore ? 'AGAIN' : ''}</span>{/snippet}
          </PanelButton>
        {/if}
        {@render find()}
      </div>
    {/if}

    <BackupRestore />

    {#if showBar}
      <LibraryBar {desk} onexport={() => exportSlots(dragged, 'Kiwi-106 patches.syx', desk.picked.source)} find={desk.two ? find : undefined} />
    {/if}

    {#if desk.query}
      {#if desk.two}
        <!-- Group keys to drag a result to. -->
        <div class="library-tabs library-tabs-alone">
          <span class="library-tabs-title">GROUP</span>
          {#each GROUPS as g, i (g)}
            <button class="library-tab" data-group={i} data-side={desk.synthSide} onclick={() => desk.show(desk.synthSide, i)}>{g}</button>
          {/each}
        </div>
      {/if}
      {#if findable < PATCH_COUNT}
        <div class="library-unread">
          <span>{findable} of {PATCH_COUNT} read</span>
          <button class="kp-strip-key" disabled={!app.client || app.jobRunning} onclick={() => readRange(0, PATCH_COUNT)}>READ ALL</button>
        </div>
      {/if}
      <div class="library-results" data-list data-across={4}>
        {#each desk.matches as index (index)}
          <LibrarySlot {desk} {drag} spot={{ source: SYNTH, index }} number={patchNumber(index)} result onpick={pick} />
        {/each}
      </div>
    {:else if desk.two}
      <div class="library-two">
        {#each [0, 1] as side (side)}
          {const file = $derived(desk.files[side])}
          <section class="library-side" aria-label={side ? 'Right chart' : 'Left chart'} onpointerdown={() => (desk.side = side)}>
            <div class="library-tabs">
              <span class="library-tabs-title">GROUP</span>
              {#each GROUPS as g, i (g)}
                <button class={['library-tab', { 'is-on': desk.groups[side] === i }]} aria-pressed={desk.groups[side] === i} data-group={i} data-side={side} onclick={() => desk.show(side, i)}>{g}</button>
              {/each}
              {#if file}
                <button class="library-tab library-tab-file is-on" title="Close the file" onclick={() => desk.openFile(side, null)}>{file.name} ✕</button>
              {:else}
                <button class="library-tab library-tab-file" onclick={() => ((opening = side), openInput.click())}>OPEN FILE</button>
              {/if}
            </div>
            <LibraryChart {desk} {drag} source={file ? side : SYNTH} group={desk.groups[side]} half onpick={pick} />
          </section>
        {/each}
      </div>
    {:else}
      <LibraryChart {desk} {drag} source={SYNTH} group={desk.group} onpick={pick} />
    {/if}
  </PanelBoard>
</PanelShell>

{#if drag.at && dragged.length}
  <div class="library-ghost" style:left="{drag.at.x + 14}px" style:top="{drag.at.y + 12}px">
    <b class="library-ghost-title">{desk.modeFor(drag.at.copy) === 'copy' ? 'Copy' : 'Swap'} {dragged.length}</b>
    {#each dragged.slice(0, DRAG_NAMED) as index (index)}
      {const p = $derived(desk.at({ source: desk.picked.source, index }))}
      <span class="library-ghost-row"><span class="library-ghost-num">{patchDigits(index)}</span><span class="library-ghost-name kp-lcd">{p ? getPatchName(p) || '—' : '·'}</span></span>
    {/each}
    {#if dragged.length > DRAG_NAMED}<span class="library-ghost-row">and {dragged.length - DRAG_NAMED} more</span>{/if}
  </div>
{/if}

<style>
  .library-head {
    display: flex;
    align-items: flex-end;
    gap: 24px;
    padding: 12px 8px 14px;
  }

  .library-spacer {
    flex: 1;
  }

  .library-meter {
    width: 160px;
    height: 8px;
    border-radius: 2px;
    background: #111;
    box-shadow: inset 0 1px 2px #000;
    overflow: hidden;
  }

  .library-meter-fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--kiwi-led-on), var(--kiwi-btn-orange));
    box-shadow: 0 0 6px var(--kiwi-led-on);
  }

  .library-two-key.is-on {
    background: var(--kiwi-btn-orange);
    color: var(--mv-key-ink);
  }

  .library-groups {
    position: relative;
  }

  /* Lies over the eight keys and takes no clicks; a drag finds it by its place. */
  .library-group-drops {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    pointer-events: none;
  }

  .library-find {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 330px;
    padding: 9px 12px;
    border-radius: 4px;
    background: var(--kiwi-readout-bg);
    box-shadow: var(--mv-glass-shadow);
    color: var(--kiwi-print-dim);
  }

  .library-find.is-narrow {
    width: 250px;
  }

  .library-find:focus-within {
    box-shadow: 0 0 0 2px var(--kiwi-btn-orange);
  }

  .library-find input {
    flex: 1;
    min-width: 0;
    border: none;
    background: none;
    padding: 0;
    outline: none;
    color: var(--kiwi-print);
    font-size: 14px;
  }

  .library-find input::-webkit-search-cancel-button {
    display: none;
  }

  .library-find-count {
    white-space: nowrap;
    font-weight: 500;
  }

  .library-unread {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px 10px;
    font-size: 12px;
    color: var(--kiwi-print-dim);
  }

  .library-results {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    align-content: start;
    gap: 5px 16px;
    padding: 0 8px 12px;
  }

  .library-two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 26px;
    padding: 0 4px 8px;
  }

  .library-side {
    border-radius: 7px;
    padding: 10px 12px 12px;
    background: var(--mv-tint);
  }

  .library-tabs {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 12px;
  }

  .library-tabs-alone {
    padding: 0 8px;
  }

  .library-tabs-title {
    margin-right: 8px;
    font-size: 12px;
    font-weight: 700;
    color: var(--kiwi-print);
  }

  .library-tab {
    min-width: 28px;
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
    font-weight: 700;
    background: var(--mv-key-face);
    box-shadow: var(--mv-key-shadow);
    color: var(--kiwi-print);
  }

  .library-tab.is-on {
    background: var(--mv-blue);
    color: var(--mv-key-ink);
  }

  .library-tab-file {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .library-ghost {
    position: fixed;
    z-index: var(--z-overlay);
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 190px;
    padding: 8px;
    border-radius: 5px;
    background: var(--mv-chrome);
    box-shadow:
      0 14px 34px var(--mv-drop),
      0 0 0 1.5px var(--kiwi-btn-orange);
    pointer-events: none;
  }

  .library-ghost-title {
    padding: 2px 2px 4px;
    font-size: 11px;
    color: var(--mv-changed);
  }

  .library-ghost-row {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 10px;
    color: var(--kiwi-print);
  }

  .library-ghost-num {
    width: 16px;
  }

  .library-ghost-name {
    flex: 1;
    min-width: 0;
    padding: 3px 5px;
    border-radius: 2px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 10.5px;
  }

  :global(.panel-shell-touch) .library-head {
    flex-wrap: wrap;
    gap: 8px 14px;
    padding: 4px 4px 8px;
  }

  /* The lit key says which group: the chart needs the height. */
  :global(.panel-shell-touch) .library-group-readout,
  :global(.panel-shell-touch) .library-groups :global(.kp-legend-line) {
    display: none;
  }

  :global(.panel-shell-touch) .library-find {
    min-height: var(--panel-touch);
    padding-block: 0;
  }

  /* Safari zooms in on a field with type under 16 px. */
  :global(.panel-shell-touch) .library-find input {
    align-self: stretch;
    font-size: 16px;
  }

  :global(.panel-shell-touch) .library-unread {
    font-size: 13px;
  }

  :global(.panel-shell-touch) .library-results {
    gap: 4px 8px;
    padding-inline: 0;
  }

  :global(.panel-shell-touch) .library-two {
    gap: 12px;
    padding-inline: 0;
  }

  :global(.panel-shell-touch) .library-side {
    padding: 8px 6px;
  }

  :global(.panel-shell-touch) .library-tabs {
    flex-wrap: wrap;
    gap: 4px;
  }

  :global(.panel-shell-touch) .library-tab {
    min-width: var(--panel-touch);
    height: var(--panel-touch);
    font-size: 13px;
  }

  :global(.panel-shell-touch) .library-tabs-title {
    display: none;
  }
</style>
