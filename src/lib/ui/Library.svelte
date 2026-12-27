<script lang="ts">
  import { app } from '../state.svelte';
  import { getPatchName, PATCH_COUNT, PATCHES_PER_GROUP, patchLocation } from '../protocol/patch';
  import { getSequenceName } from '../protocol/sequence';
  import { parseJunoSyx } from '../protocol/juno106';
  import { buildSyx, parseSyx } from '../protocol/syxfile';
  import BackupRestore from './BackupRestore.svelte';
  import { backupJob } from './backup.svelte';
  import { Confirm } from './confirm.svelte';
  import { saveFile } from './download';
  import Led from './panel/Led.svelte';
  import OptionKeys from './panel/OptionKeys.svelte';
  import PanelBoard from './panel/PanelBoard.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import PanelShell from './panel/PanelShell.svelte';
  import SevenSeg from './panel/SevenSeg.svelte';
  import { libraryJob } from './libraryJob.svelte';
  import { WriteAll } from './writeAll.svelte';

  let group = $state(0);
  let selected = $state<number | null>(null);
  /** What the last import did, shown until the next job. */
  let imported = $state('');
  const ARMED_MS = 4000;
  const store = new Confirm(ARMED_MS);
  const writeAll = new WriteAll();
  /** WRITE is armed for the sound on screen when it was pressed. */
  const armedStore = $derived((app.rev, store.armed(app.editBuffer)));
  let fileInput: HTMLInputElement;
  let backupInput: HTMLInputElement;

  const slots = $derived(Array.from({ length: PATCHES_PER_GROUP }, (_, i) => group * PATCHES_PER_GROUP + i));
  function slotNumber(index: number): string {
    const loc = patchLocation(index);
    return `${loc.bank}${loc.patch}`;
  }

  function slotName(p: Uint8Array | null): string {
    return p ? getPatchName(p) || '—' : '·';
  }

  function describeSlot(index: number): string {
    const loc = patchLocation(index);
    return `group ${loc.group}, bank ${loc.bank}, patch ${loc.patch}`;
  }

  const known = $derived(app.library.filter(Boolean).length);
  const held = $derived(app.library.some(Boolean) || app.pending.size > 0);

  /** Each patch read is also loaded into the synth's edit buffer, in place of the one on screen. */
  const putBack = () => app.resendSound().catch((e) => app.fail(e));

  async function readRange(from: number, to: number) {
    const client = app.client;
    if (!client || app.jobRunning) return;
    libraryJob.start('Reading');
    imported = '';
    await app.exclusive(async () => {
      const lib = app.library.slice();
      try {
        for (let i = from; i < to && !libraryJob.canceled && app.client === client; i++) {
          lib[i] = await client.getPatch(i);
          libraryJob.progress = (i - from + 1) / (to - from);
          if ((i - from) % 8 === 7 && app.client === client) app.library = lib.slice();
        }
      } catch (e) {
        app.fail(e);
      } finally {
        if (app.client === client) {
          app.library = lib;
          await putBack();
        } else app.fail(new Error('Connection changed: reading stopped'));
      }
    });
    libraryJob.end();
  }

  async function writePending() {
    const writes = writeAll.press();
    if (!writes) return;
    libraryJob.start('Writing');
    imported = '';
    await app.writePatches(writes, () => libraryJob.canceled, () => {}, (done, total) => (libraryJob.progress = done / total));
    libraryJob.end();
  }

  async function open(index: number) {
    selected = index;
    store.disarm();
    const p = app.patchAt(index);
    try {
      if (app.pending.has(index) && p) await app.auditionPatch(p, null);
      else if (app.client) await app.loadPatch(index);
      else if (p) await app.auditionPatch(p, index);
    } catch (e) {
      app.fail(e);
    }
  }

  async function storeHere() {
    if (selected === null || !store.press(app.editBuffer)) return;
    try {
      await app.storeEditBuffer(selected);
    } catch (e) {
      app.fail(e);
    }
  }

  async function importFile(file: File) {
    imported = '';
    app.error = '';
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseJunoSyx(bytes, group) ?? parseSyx(bytes);
    const placed = new Map<number, Uint8Array>();
    let single: Uint8Array | null = null;
    for (const p of parsed.patches) {
      if (p.index === null) single = p.data;
      else placed.set(p.index, p.data);
    }
    if (!app.importPatches(placed)) {
      imported = `Not imported: write or discard the ${app.pending.size} first`;
      return;
    }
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

  function exportRange(from: number, to: number, name: string) {
    const entries = [];
    for (let i = from; i < to; i++) {
      const data = app.patchAt(i);
      if (data) entries.push({ index: i, data });
    }
    if (!entries.length) return;
    saveFile(buildSyx(entries), app.demo ? name.replace('Kiwi-106', 'Kiwi-106 demo') : name).then(
      (where) => (imported = where),
      (e) => app.fail(e),
    );
  }
</script>

<PanelShell designWidth={1500}>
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
      <button class="kp-strip-key" disabled={!app.client || app.jobRunning} onclick={() => readRange(group * PATCHES_PER_GROUP, (group + 1) * PATCHES_PER_GROUP)}>READ GROUP {group + 1}</button>
      <button class="kp-strip-key" disabled={!app.client || app.jobRunning} onclick={() => readRange(0, PATCH_COUNT)}>READ ALL</button>
      <button class="kp-strip-key" disabled={app.jobRunning} onclick={() => fileInput.click()}>IMPORT .SYX</button>
      <button class="kp-strip-key" disabled={!held} onclick={() => exportRange(group * PATCHES_PER_GROUP, (group + 1) * PATCHES_PER_GROUP, `Kiwi-106 group ${group + 1}.syx`)}>EXPORT GROUP</button>
      <button class="kp-strip-key" disabled={!held} onclick={() => exportRange(0, PATCH_COUNT, 'Kiwi-106 library.syx')}>EXPORT ALL</button>
    {/if}
    <input
      bind:this={fileInput}
      type="file"
      accept=".syx,application/octet-stream"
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
  {/snippet}

  <PanelBoard>
    <div class="library-head">
      <OptionKeys label="GROUP" options={['1', '2', '3', '4', '5', '6', '7', '8']} value={group} onchange={(g) => (group = g)} width={40} ink="var(--kiwi-ink-page4)" />
      <div class="kp-group">
        <span class="kp-legend">GROUP</span>
        <SevenSeg text={String(group + 1)} />
      </div>
      <span class="library-spacer"></span>
      {#if selected !== null}
        <div class="kp-group">
          <span class="kp-legend">SELECTED<br />BANK PATCH</span>
          <SevenSeg text={slotNumber(selected) + (app.dirty ? '.' : '')} />
          <span class="kp-legend kp-tiny">GROUP {patchLocation(selected).group}</span>
        </div>
        <PanelButton color="orange" led={armedStore} onclick={storeHere} width={44} title="Store the current sound in the selected slot. Click twice.">
          {#snippet top()}WRITE{/snippet}
          {#snippet bottom()}<span class="kp-tiny" style:color="var(--kiwi-ink-page2)">{armedStore ? 'AGAIN' : ''}</span>{/snippet}
        </PanelButton>
      {/if}
      {#if app.pending.size}
        <div class="kp-group">
          <span class="kp-legend library-pending" role="status">
            {#if writeAll.armed}
              REPLACES {app.pending.size} PATCHES<br />IN {writeAll.groups.length === 1 ? 'GROUP' : 'GROUPS'} {writeAll.groups.join(', ')}
            {:else}
              {app.pending.size} IMPORTED<br />NOT ON SYNTH
            {/if}
          </span>
          <PanelButton color="orange" led={writeAll.armed} disabled={!app.client || !!libraryJob.doing || app.jobRunning} onclick={writePending} width={60}>
            {#snippet bottom()}<span class="kp-tiny">{writeAll.armed ? 'PRESS AGAIN' : 'WRITE ALL'}</span>{/snippet}
          </PanelButton>
          <PanelButton disabled={!!libraryJob.doing || app.jobRunning} onclick={() => ((imported = ''), app.discardImports())} width={60}>
            {#snippet bottom()}<span class="kp-tiny">DISCARD</span>{/snippet}
          </PanelButton>
        </div>
      {/if}
    </div>

    <BackupRestore />

    <div class="library-chart">
      {#each Array(8) as _, bank (bank)}
        <div class="library-bank">
          <h3 class="kp-bar kp-bar-small library-bank-title">BANK {bank + 1}</h3>
          {#each slots.slice(bank * 8, bank * 8 + 8) as index (index)}
            <button
              class={['library-slot', { 'is-selected': selected === index, 'is-pending': app.pending.has(index) }]}
              disabled={!!libraryJob.doing || app.jobRunning}
              onclick={() => open(index)}
            >
              <span class="library-slot-num">{slotNumber(index)}</span>
              <span class="library-slot-name kp-lcd">{slotName(app.patchAt(index))}</span>
              <Led on={app.currentIndex === index} />
            </button>
          {/each}
        </div>
      {/each}
    </div>
    <p class="library-hint">Click a patch to load it · WRITE stores the current sound in the selected slot (turn off memory protect on the back of the synth)</p>
  </PanelBoard>
</PanelShell>

<style>
  .library-head {
    display: flex;
    align-items: flex-end;
    gap: 24px;
    padding: 12px 8px 14px;
  }

  .library-pending {
    color: var(--kiwi-ink-page2);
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

  .library-chart {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 10px;
    padding: 0 4px 8px;
  }

  .library-bank {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .library-bank-title {
    margin-bottom: 4px;
  }

  /* One line of the patch chart: printed number, red LED name window, current-patch LED */
  .library-slot {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 6px 3px 4px;
    background: transparent;
    box-shadow: none;
    border-radius: 1px;
    color: var(--kiwi-print);
    text-align: left;
  }

  .library-slot:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.06);
    filter: none;
  }

  .library-slot:active:not(:disabled) {
    transform: none;
    box-shadow: none;
  }

  .library-slot.is-selected {
    background: rgb(255 153 51 / 0.18);
    box-shadow: inset 0 0 0 1px var(--kiwi-btn-orange);
  }

  .library-slot-num {
    font-family: var(--font-print);
    font-size: 10px;
    width: 16px;
    flex: none;
  }

  .library-slot-name {
    flex: 1;
    min-width: 0;
    font-size: 10.5px;
    padding: 3px 5px;
    border-radius: 2px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    box-shadow: inset 0 1px 3px #000;
  }

  .library-slot.is-pending .library-slot-name {
    color: var(--kiwi-ink-page2);
    text-shadow: 0 0 6px rgb(255 242 58 / 0.5);
  }

  .library-hint {
    margin: 10px 8px 6px;
    font-family: var(--font-print);
    font-size: 9.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--kiwi-print-dim);
  }
</style>
