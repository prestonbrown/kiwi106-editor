<script lang="ts">
  import { onMount } from 'svelte';
  import { CLOCK_DIVIDE } from '../../protocol/patch';
  import { MAX_STEPS, NAME_LENGTH } from '../../protocol/sequence';
  import { stepsPerBeat } from '../../protocol/timing';
  import { app } from '../../state.svelte';
  import { editor } from '../../seq/editor.svelte';
  import { type MidiImport, readMidiFile, writeMidiFile } from '../../seq/midifile';
  import { STEP_SETTINGS } from '../../seq/stepSettings';
  import { saveFile } from '../download';
  import * as globals from '../globalValues.svelte';
  import { set, val } from '../patchValues.svelte';
  import { typesText } from '../typesText';
  import { NOTE_NAMES } from '../../noteNames';
  import { readNames } from '../readNames.svelte';
  import NoteGrid from './NoteGrid.svelte';
  import PatternStrip from './PatternStrip.svelte';
  import SlotKeys from './SlotKeys.svelte';
  import { SCALES, view, ZOOMS } from './view.svelte';
  import './sequence.css';

  let picked = $state.raw<{ file: string; song: MidiImport } | null>(null);
  let fileInput: HTMLInputElement;

  $effect(() => {
    void app.client;
    void editor.connect();
  });

  // Keys played on another page are not steps.
  onMount(() => () => editor.recording && editor.record(false));

  const chosen = $derived(editor.selection.size);
  const cannotPlay = $derived(!app.client || editor.busy);
  const recordedSteps = $derived(Object.keys(editor.settings).length);

  /** The sound's own tempo when it has one, else the synth's. */
  function tempo(by: number) {
    if (val('patchTempo')) return set('patchTempo')(Math.max(1, Math.min(255, val('patchTempo') + by)));
    globals.set('clockRate')(Math.max(0, Math.min(globals.max('clockRate'), globals.val('clockRate') + by)));
  }

  function shortcut(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (typesText(t) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') e.shiftKey ? editor.redo() : editor.undo();
      else if (k === 'y') editor.redo();
      else if (k === 'c') editor.copy();
      else if (k === 'x') (editor.copy(), editor.remove());
      else if (k === 'v') editor.paste();
      else if (k === 'a') editor.selection = new Set(editor.notes);
      else return;
    } else if (k === ' ' && !t.closest('button, select, summary')) e.repeat || editor.play(!editor.playing);
    else if (k === 'escape') (editor.selection = new Set()), editor.recording && editor.record(false);
    else if (k === 'delete' || k === 'backspace') editor.remove();
    else return;
    e.preventDefault();
  }

  async function openFile() {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const song = readMidiFile(new Uint8Array(await file.arrayBuffer()), stepsPerBeat(val('seqClockDivide')));
      const name = file.name.replace(/\.midi?$/i, '');
      if (!song.tracks.length) throw new Error('No notes in this MIDI file');
      if (song.tracks.length === 1) take(name, song, 0);
      else picked = { file: name, song };
    } catch (e) {
      app.fail(e);
    }
  }

  function take(name: string, song: MidiImport, track: number) {
    const { notes, left, length } = song.tracks[track];
    picked = null;
    editor.replace(notes, length, name.slice(0, NAME_LENGTH));
    const lost = left ? `${left} notes did not fit: six at a time, ${MAX_STEPS} steps. ` : '';
    editor.message = lost + (song.bpm && Math.round(song.bpm) !== Math.round(editor.bpm) ? `The file plays at ${Math.round(song.bpm)} BPM.` : '');
  }

  async function saveMidi() {
    const name = editor.name.trim() || 'Sequence';
    try {
      const bytes = writeMidiFile(editor.notes, editor.length, { name, bpm: editor.bpm, stepsPerBeat: stepsPerBeat(val('seqClockDivide')) });
      editor.message = await saveFile(bytes, `${name.replace(/[^\w -]/g, '_')}.mid`);
    } catch (e) {
      app.fail(e);
    }
  }
</script>

<!-- U+FE0E after each arrow: iPadOS draws it as an emoji without. -->
<svelte:window onkeydown={shortcut} />

<div class="seq-page kp-plastic">
  <section>
    <h2 class="kp-bar kp-bar-small seq-bar"><span>SEQUENCE</span><span class="seq-message" role="status">{editor.message}</span></h2>
    <div class="seq-tools">
      <SlotKeys kind="sequence" />
      {#if readNames.reading || app.storedNames.sequence.includes(null) || app.storedNames.pattern.includes(null)}<button class="seq-key is-blue" disabled={readNames.disabled} title={readNames.why} onclick={readNames.press}>{readNames.reading ? 'STOP READING' : 'READ NAMES'}</button>{/if}
    </div>
    <div class="seq-tools">
      <div class="seq-keys-row">
        <button class={['seq-key seq-play is-orange', { 'is-on': editor.playing }]} aria-pressed={editor.playing} disabled={cannotPlay} onclick={() => editor.play(!editor.playing)}>{editor.playing ? 'STOP' : 'PLAY'}</button>
        <button class={['seq-key', { 'is-on': editor.recording }]} aria-pressed={editor.recording} onclick={() => editor.record(!editor.recording)}>RECORD STEPS</button>
        {#if editor.recording}
          <button class="seq-key" onclick={() => editor.rest()}>REST</button>
          <button class="seq-key" onclick={() => editor.tie()}>TIE</button>
        {/if}
      </div>
      <label class="seq-group"><span>NAME</span><input class="seq-name" maxlength={NAME_LENGTH} size="20" value={editor.name} onchange={(e) => editor.rename(e.currentTarget.value)} /></label>
      <div class="seq-group">
        <span>STEPS</span>
        <div class="seq-keys-row">
          <input class="seq-led" inputmode="numeric" aria-label="Steps" value={editor.length} onchange={(e) => { const n = Math.round(+e.currentTarget.value); if (n) editor.setLength(n); e.currentTarget.value = String(editor.length); }} />
          <button class="seq-key is-blue" aria-label="One step less" onclick={() => editor.setLength(editor.length - 1)}>−</button>
          <button class="seq-key is-blue" aria-label="One step more" onclick={() => editor.setLength(editor.length + 1)}>+</button>
        </div>
      </div>
      <label class="seq-group"><span>RATE</span>
        <select class="seq-pick" value={val('seqClockDivide')} disabled={!app.client} onchange={(e) => set('seqClockDivide')(+e.currentTarget.value)}>
          {#each CLOCK_DIVIDE as text, i (text)}<option value={i}>{text}</option>{/each}
        </select>
      </label>
      <div class="seq-group">
        <span>{app.clockFrom ? 'BPM, FROM CLOCK' : val('patchTempo') ? 'BPM, THIS SOUND' : 'BPM, ALL SOUNDS'}</span>
        <div class="seq-keys-row">
          <output class="seq-led">{Math.round(editor.bpm)}</output>
          <button class="seq-key is-blue" aria-label="Slower" disabled={!app.client || !!app.clockFrom} onclick={() => tempo(-1)}>−</button>
          <button class="seq-key is-blue" aria-label="Faster" disabled={!app.client || !!app.clockFrom} onclick={() => tempo(1)}>+</button>
        </div>
      </div>
      <div class="seq-keys-row seq-end">
        <button class="seq-key is-blue" disabled={!editor.canUndo} onclick={() => editor.undo()}>UNDO</button>
        <button class="seq-key is-blue" disabled={!editor.canRedo} onclick={() => editor.redo()}>REDO</button>
      </div>
    </div>

    {#if picked}
      <div class="seq-tools seq-tracks">
        <span>Which track of {picked.file}?</span>
        {#each picked.song.tracks as t, i (i)}<button class="seq-key" onclick={() => take(picked!.file, picked!.song, i)}>{t.name || `Track ${i + 1}`} ({t.notes.length})</button>{/each}
        <button class="seq-key is-blue" onclick={() => (picked = null)}>CANCEL</button>
      </div>
    {/if}

    <NoteGrid>
      {#snippet settingPicker()}
        <select class="seq-setting" aria-label="Setting to change per step" bind:value={view.setting} onchange={() => view.save()}>
          {#each STEP_SETTINGS as s (s.id)}<option value={s.id}>{s.label}{editor.settings[s.id] ? ' •' : ''}</option>{/each}
        </select>
      {/snippet}
    </NoteGrid>

    <div class="seq-tools seq-below">
      <div class="seq-group">
        <span>CHOSEN NOTES{chosen ? `: ${chosen}` : ''}</span>
        <div class="seq-keys-row">
          <button class={['seq-key is-blue', { 'is-on': view.selecting }]} aria-pressed={view.selecting} onclick={() => (view.selecting = !view.selecting)}>CHOOSE</button>
          <button class="seq-key is-blue" disabled={!chosen} onclick={() => editor.copy()}>COPY</button>
          <button class="seq-key is-blue" disabled={!editor.copied.length} onclick={() => editor.paste()}>PASTE</button>
          <button class="seq-key is-blue" disabled={!chosen} onclick={() => editor.remove()}>DELETE</button>
          <button class="seq-key is-blue" aria-label="Earlier" disabled={!chosen} onclick={() => editor.shift(-1, 0)}>◀︎</button>
          <button class="seq-key is-blue" aria-label="Later" disabled={!chosen} onclick={() => editor.shift(1, 0)}>▶︎</button>
          <button class="seq-key is-blue" disabled={!chosen} onclick={() => editor.shift(0, 12)}>OCT +</button>
          <button class="seq-key is-blue" disabled={!chosen} onclick={() => editor.shift(0, -12)}>OCT −</button>
          <button class="seq-key is-blue" disabled={!chosen} title="Go to these notes without a new attack" onclick={() => editor.slide()}>SLIDE</button>
        </div>
      </div>
      <div class="seq-group">
        <span>WHOLE SEQUENCE</span>
        <div class="seq-keys-row">
          <button class="seq-key is-blue" disabled={editor.length * 2 > MAX_STEPS} onclick={() => editor.double()}>DOUBLE</button>
          <button class="seq-key is-blue" onclick={() => editor.reverse()}>REVERSE</button>
          <button class="seq-key is-blue" onclick={() => editor.clear()}>CLEAR</button>
        </div>
      </div>
      <div class="seq-group">
        <span>SCALE</span>
        <div class="seq-keys-row">
          <select class="seq-pick" aria-label="Root" bind:value={view.root} disabled={!view.scale} onchange={() => view.save()}>{#each NOTE_NAMES as n, i (n)}<option value={i}>{n}</option>{/each}</select>
          <select class="seq-pick" aria-label="Scale" bind:value={view.scale} onchange={() => view.save()}>{#each SCALES as s, i (s.name)}<option value={i}>{s.name}</option>{/each}</select>
        </div>
      </div>
      <div class="seq-group">
        <span>STEPS SHOWN</span>
        <div class="seq-keys-row">
          {#each ZOOMS as z (z)}<button class={['seq-key is-blue', { 'is-on': view.zoom === z }]} aria-pressed={view.zoom === z} onclick={() => ((view.zoom = z), view.save())}>{z}</button>{/each}
        </div>
      </div>
      <div class="seq-group">
        <span>FILE</span>
        <div class="seq-keys-row">
          <button class="seq-key" onclick={() => fileInput.click()}>OPEN MIDI</button>
          <button class="seq-key" disabled={!editor.notes.length} onclick={saveMidi}>SAVE MIDI</button>
          <input bind:this={fileInput} type="file" accept=".mid,.midi,audio/midi" hidden onchange={openFile} />
        </div>
      </div>
      <details class="seq-help">
        <summary aria-label="How to use this page">ⓘ</summary>
        <p>Draw notes on the grid. Changes play the next time round.</p>
        <ul>
          <li>Tap: add or remove. Drag a note to move it, its right end to make it longer.</li>
          <li>CHOOSE, or Shift and drag: choose several notes.</li>
          <li>Lowest lane: one setting, changed step by step. Double-click a bar to clear it.</li>
          <li>MIDI OUT: how loud another synth plays each note. For accents on the Kiwi-106, change Volume or Cutoff.</li>
          <li>Changed settings play only with this editor connected. The synth cannot store them.</li>
          <li>Arrows move chosen notes, Shift and up or down by an octave.</li>
          <li>Space: play. Ctrl+Z: undo. Ctrl+C and Ctrl+V: copy and paste.</li>
        </ul>
      </details>
    </div>
    {#if recordedSteps}<p class="seq-note-line">Per-step changes play from this editor. The synth does not store them.</p>{/if}
  </section>

  <section>
    <h2 class="kp-bar kp-bar-small seq-bar"><span>PATTERN</span></h2>
    <PatternStrip />
  </section>
</div>
