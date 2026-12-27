<script lang="ts">
  import { onMount, type Snippet, untrack } from 'svelte';
  import { MAX_STEPS, NOTE_MAX, NOTE_MIN, VOICES } from '../../protocol/sequence';
  import { app } from '../../state.svelte';
  import { editor } from '../../seq/editor.svelte';
  import { countPerStep, DEFAULT_LEVEL, end, type Note, type Notes, place, without } from '../../seq/notes';
  import { STEP_SETTINGS } from '../../seq/stepSettings';
  import { isBlackKey, noteName } from '../../noteNames';
  import { newGesture } from '../modern/history';
  import { max, val } from '../patchValues.svelte';
  import { HeldKeys, keyEvents, releaseOutside } from '../panel/heldKeys.svelte';
  import StepLane from './StepLane.svelte';
  import { view } from './view.svelte';

  // The notes as a piano roll, with the lanes that belong to the steps under it.
  let { settingPicker }: { settingPicker: Snippet } = $props();

  const ROW = 20;
  const KEYS_PX = 82;
  const ROWS = NOTE_MAX - NOTE_MIN + 1;
  const PIANO = Array.from({ length: ROWS }, (_, i) => NOTE_MAX - i);
  /** Pointer travel under this is a tap. */
  const TAP_PX = 4;
  const EDGE_PX = 9;
  const ACCENT = 'var(--kiwi-btn-orange)';

  let scroller: HTMLDivElement;
  let grid: HTMLDivElement;
  let width = $state(1200);
  let scrollLeft = $state(0);
  const touch = matchMedia('(pointer: coarse)').matches;
  const minStep = touch ? 24 : 9;
  const stepPx = $derived(Math.max(minStep, (width - KEYS_PX) / view.zoom));
  /** Whole screens of steps, with room after the end to draw in. */
  const shownSteps = $derived(Math.min(MAX_STEPS, Math.max(view.zoom, Math.ceil((editor.length + 1) / 16) * 16)));
  const gridPx = $derived(shownSteps * stepPx);
  const bar = $derived(view.beatSteps * 4);
  const counts = $derived(countPerStep(editor.notes, shownSteps));
  const setting = $derived(STEP_SETTINGS.find((s) => s.id === view.setting) ?? STEP_SETTINGS[0]);

  const rowTop = (note: number) => (NOTE_MAX - note) * ROW;
  const rowColor = (note: number) => {
    if (view.scale && view.inScale(note)) return note % 12 === view.root ? 'var(--seq-row-root)' : 'var(--seq-row-in)';
    return view.scale || isBlackKey(note) ? 'var(--seq-row-dark)' : 'var(--seq-row-light)';
  };
  // The rows repeat every octave.
  const rows = $derived(
    `linear-gradient(180deg, ${Array.from({ length: 12 }, (_, i) => `${rowColor(NOTE_MAX - i)} ${i * ROW}px ${(i + 1) * ROW - 1}px, var(--seq-line) ${(i + 1) * ROW - 1}px ${(i + 1) * ROW}px`).join(', ')})`,
  );
  const lines = (every: number, color: string) => `repeating-linear-gradient(90deg, ${color} 0 1px, transparent 1px ${every * stepPx}px)`;
  const background = $derived(
    [lines(bar, 'var(--seq-bar-line)'), lines(view.beatSteps, 'var(--seq-beat-line)'), lines(1, 'var(--seq-line)'), rows].join(', '),
  );

  // ---- Drawing and dragging -----------------------------------------------------------------

  type Drag =
    | { kind: 'draw' | 'move' | 'length'; pointer: number; x: number; y: number; from: { step: number; note: number }; base: Notes; which: Note[]; grabbed: Note; gesture: number; moved: boolean; tapped: boolean }
    | { kind: 'box'; pointer: number; x: number; y: number; from: { step: number; note: number }; to: { step: number; note: number }; before: ReadonlySet<Note> };
  let drag = $state.raw<Drag | null>(null);
  /** Length of the next note drawn. */
  let lastLength = 1;
  /** The square the arrow keys are on. */
  let cursor = $state({ step: 0, note: 60 });
  let gridFocused = $state(false);

  /** Moves to a square, which is also where PASTE puts notes. */
  function goTo(p: { step: number; note: number }) {
    cursor = p;
    if (!editor.recording) editor.cursor = p.step;
  }

  function at(e: PointerEvent | MouseEvent): { step: number; note: number } {
    const r = grid.getBoundingClientRect();
    return {
      step: Math.max(0, Math.min(shownSteps - 1, Math.floor((e.clientX - r.left) / stepPx))),
      note: Math.max(NOTE_MIN, Math.min(NOTE_MAX, NOTE_MAX - Math.floor((e.clientY - r.top) / ROW))),
    };
  }

  const noteAt = (p: { step: number; note: number }) => editor.notes.find((n) => n.note === p.note && n.step <= p.step && end(n) > p.step);

  function down(e: PointerEvent) {
    // A second finger does not take over from the first.
    if (e.button === 1 || drag) return;
    const p = at(e);
    const hit = noteAt(p);
    goTo(p);
    if (e.button === 2) {
      if (hit) editor.remove(new Set([hit]));
      return;
    }
    grid.setPointerCapture(e.pointerId);
    const selecting = view.selecting || e.shiftKey || e.ctrlKey || e.metaKey;
    if (!hit && selecting) {
      const before = e.shiftKey || e.ctrlKey || e.metaKey ? editor.selection : new Set<Note>();
      editor.selection = before;
      drag = { kind: 'box', pointer: e.pointerId, x: e.clientX, y: e.clientY, from: p, to: p, before };
      return;
    }
    if (hit && selecting) {
      const s = new Set(editor.selection);
      if (!s.delete(hit)) s.add(hit);
      editor.selection = s;
      if (!s.has(hit)) return;
    }
    const common = { pointer: e.pointerId, x: e.clientX, y: e.clientY, from: p, gesture: newGesture(), moved: false };
    if (hit) {
      const right = grid.getBoundingClientRect().left + end(hit) * stepPx;
      const edge = right - e.clientX < Math.min(EDGE_PX, stepPx / 3);
      const which = editor.selection.has(hit) ? [...editor.selection] : [hit];
      drag = { ...common, kind: edge ? 'length' : 'move', base: editor.notes, which, grabbed: hit, tapped: !selecting };
      return;
    }
    const level = editor.notes.findLast((n) => n.step <= p.step)?.level ?? DEFAULT_LEVEL;
    const length = Math.max(1, Math.min(lastLength, MAX_STEPS - p.step));
    const made = (l: number): Note => ({ step: p.step, note: p.note, length: l, level, slide: false });
    const base = editor.notes;
    // A shorter note fits where the last length does not.
    const note = [length, 1].map(made).find((n) => place(base, [n]));
    if (!editor.edit(note ? place(base, [note]) : null, note ? [note] : [], common.gesture)) return;
    editor.preview(p.note);
    drag = { ...common, kind: 'draw', base, which: [note!], grabbed: note!, tapped: false };
  }

  function move(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    const p = at(e);
    if (drag.kind === 'box') {
      drag = { ...drag, to: p };
      const [s0, s1] = [Math.min(drag.from.step, p.step), Math.max(drag.from.step, p.step)];
      const [n0, n1] = [Math.min(drag.from.note, p.note), Math.max(drag.from.note, p.note)];
      editor.selection = new Set([...drag.before, ...editor.notes.filter((n) => n.step <= s1 && end(n) > s0 && n.note >= n0 && n.note <= n1)]);
      return;
    }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < TAP_PX) return;
    const { base, which, grabbed, from, gesture } = drag;
    let edited: Note[];
    if (drag.kind === 'move') {
      const by = Math.max(-Math.min(...which.map((n) => n.step)), Math.min(MAX_STEPS - Math.max(...which.map(end)), p.step - from.step));
      const up = Math.max(NOTE_MIN - Math.min(...which.map((n) => n.note)), Math.min(NOTE_MAX - Math.max(...which.map((n) => n.note)), p.note - from.note));
      if (!drag.moved && !by && !up) return;
      edited = which.map((n) => ({ ...n, step: n.step + by, note: n.note + up }));
      if (up !== lastUp && edited.length === 1) editor.preview(edited[0].note);
      lastUp = up;
    } else {
      const longer = drag.kind === 'draw' ? Math.max(1, p.step - grabbed.step + 1) - grabbed.length : p.step - from.step;
      if (drag.kind === 'length' && !drag.moved && !longer) return;
      edited = which.map((n) => ({ ...n, length: Math.max(1, Math.min(MAX_STEPS - n.step, n.length + longer)) }));
      lastLength = Math.max(1, grabbed.length + longer);
    }
    const next = place(without(base, new Set(which)), edited);
    drag = { ...drag, moved: true };
    editor.edit(next, edited, gesture);
  }
  let lastUp = 0;

  function up(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.kind !== 'box' && e.type !== 'pointercancel') {
      if (drag.kind !== 'draw' && !drag.moved && drag.tapped) editor.remove(new Set([drag.grabbed]));
    }
    lastUp = 0;
    drag = null;
  }

  // ---- Keys ---------------------------------------------------------------------------------

  /** Arrows act on the chosen notes, or walk over the grid when none are. */
  function key(e: KeyboardEvent) {
    const chosen = editor.selection.size > 0;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const by = arrows[e.key];
    if (by && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!chosen) {
        goTo({ step: Math.max(0, Math.min(shownSteps - 1, cursor.step + by[0])), note: Math.max(NOTE_MIN, Math.min(NOTE_MAX, cursor.note + by[1])) });
        reveal(cursor);
      } else if (e.shiftKey && by[0]) editor.lengthen(by[0]);
      else editor.shift(by[0], by[1] * (e.shiftKey ? 12 : 1));
    } else if (e.key === 'Enter' && !chosen) {
      const hit = noteAt(cursor);
      if (hit) editor.remove(new Set([hit]));
      else if (editor.edit(place(editor.notes, [{ ...cursor, length: 1, level: DEFAULT_LEVEL, slide: false }]))) editor.preview(cursor.note);
    } else return;
    e.preventDefault();
  }

  // ---- Keyboard at the left -----------------------------------------------------------------

  const press = (note: number) => {
    if (!editor.playing) app.noteOn(note);
    editor.key(note, true);
  };
  const lift = (note: number) => {
    app.noteOff(note);
    editor.key(note, false);
  };
  const held = new HeldKeys(press, lift);

  // ---- Scrolling ----------------------------------------------------------------------------

  function reveal(p: { step: number; note: number }) {
    const x = p.step * stepPx;
    const y = rowTop(p.note);
    if (x < scroller.scrollLeft || x + stepPx > scroller.scrollLeft + scroller.clientWidth - KEYS_PX) scroller.scrollLeft = x - stepPx * 2;
    if (y < scroller.scrollTop || y + ROW > scroller.scrollTop + rollHeight()) scroller.scrollTop = y - ROW * 4;
  }

  const rollHeight = () => scroller.clientHeight - lanes.offsetHeight - ruler.offsetHeight;
  let lanes: HTMLDivElement;
  let ruler: HTMLDivElement;

  /** Puts the notes in the middle of the screen. */
  function center() {
    const keys = editor.notes.map((n) => n.note);
    const middle = keys.length ? (Math.min(...keys) + Math.max(...keys)) / 2 : 54;
    scroller.scrollTop = rowTop(middle) - rollHeight() / 2 + ROW / 2;
    scroller.scrollLeft = 0;
  }

  function jump(e: PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    scroller.scrollLeft = ((e.clientX - r.left) / r.width) * MAX_STEPS * stepPx - (width - KEYS_PX) / 2;
  }

  onMount(() => releaseOutside(held, { window, document }));

  const headStep = $derived(editor.recording ? Math.min(editor.cursor, shownSteps - 1) : editor.playStep);

  // Another sequence, not an edit of this one, brings the notes back into view.
  $effect(() => {
    void editor.opened;
    untrack(center);
  });

  // Follows the step while it is in view. Once scrolled away from it, the view stays where it was put.
  let followed: number | null = null;
  $effect(() => {
    const step = headStep;
    const before = followed;
    followed = step;
    if (step === null || untrack(() => drag)) return;
    const x = step * stepPx;
    const room = scroller.clientWidth - KEYS_PX;
    const inView = (s: number) => s * stepPx >= scroller.scrollLeft && (s + 1) * stepPx <= scroller.scrollLeft + room;
    if (before !== null && !inView(before)) return;
    if (!inView(step)) scroller.scrollLeft = Math.floor(x / room) * room;
  });

  // ---- Lanes --------------------------------------------------------------------------------

  const levels = $derived.by(() => {
    const out: (number | null)[] = Array(shownSteps).fill(null);
    for (const n of editor.notes) if (n.step < shownSteps) out[n.step] = Math.max(out[n.step] ?? 0, n.level / 127);
    return out;
  });

  /** On a chosen note's step a drag sets all the chosen notes together. */
  function setLevel(step: number, value: number, gesture: number) {
    const here = editor.notes.filter((n) => n.step === step);
    const which = here.some((n) => editor.selection.has(n)) ? editor.selection : new Set(here);
    if (which.size) editor.setLevel(which, value * 127, gesture);
  }

  const settingMax = $derived(max(setting.id));
  const changes = $derived(Array.from({ length: shownSteps }, (_, i) => { const v = editor.settings[setting.id]?.[i] ?? null; return v === null ? null : v / settingMax; }));
  const chosenSteps = $derived(new Set([...editor.selection].flatMap((n) => Array.from({ length: n.length }, (_, i) => n.step + i))));
  const settingSteps = (step: number) => (chosenSteps.has(step) ? chosenSteps : [step]);
  const percent = (v: number) => `${Math.round(v * 100)}%`;
</script>

<div class="seq-roll" bind:this={scroller} bind:clientWidth={width} onscroll={() => (scrollLeft = scroller.scrollLeft)} style:--seq-keys="{KEYS_PX}px" style:--seq-grid="{gridPx}px">
  <div class="seq-roll-in">
    <div class="seq-ruler" bind:this={ruler}>
      <span class="seq-corner"></span>
      <div class="seq-ruler-steps">
        {#each { length: Math.ceil(shownSteps / view.beatSteps) }, i (i)}
          <span class={['seq-ruler-step', { 'is-bar': i % 4 === 0 }]} style:left="{i * view.beatSteps * stepPx}px">{i * view.beatSteps + 1}</span>
        {/each}
      </div>
    </div>

    <div class="seq-keys" style:height="{ROWS * ROW}px">
      {#each PIANO as note (note)}
        <div
          class={['seq-piano', { 'is-black': isBlackKey(note), 'is-down': held.down.has(note) }]}
          style:height="{ROW}px"
          role="presentation"
          {...keyEvents(held, note)}
        >{note % 12 === 0 || (view.scale && note % 12 === view.root) ? noteName(note) : ''}</div>
      {/each}
    </div>

    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class={['seq-grid', { 'is-selecting': view.selecting }]}
      id="seq-grid"
      bind:this={grid}
      role="application"
      aria-label="Notes. Step {cursor.step + 1}, {noteName(cursor.note)}{noteAt(cursor) ? ', note' : ', empty'}"
      tabindex="0"
      style:height="{ROWS * ROW}px"
      style:background-image={background}
      style:background-size="100% 100%, 100% 100%, 100% 100%, 100% {12 * ROW}px"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      oncontextmenu={(e) => e.preventDefault()}
      onfocus={() => (gridFocused = grid.matches(':focus-visible'))}
      onblur={() => (gridFocused = false)}
      onkeydown={key}
    >
      <div class="seq-past" style:left="{editor.length * stepPx}px"></div>
      {#each editor.notes as n (n)}
        {#if n.step < shownSteps}
          <div
            class={['seq-note', { 'is-chosen': editor.selection.has(n), 'is-playing': editor.playStep !== null && editor.playStep >= n.step && editor.playStep < end(n), 'is-slide': n.slide }]}
            style:left="{n.step * stepPx + 1}px"
            style:top="{rowTop(n.note) + 1}px"
            style:width="{n.length * stepPx - 2}px"
            style:height="{ROW - 3}px"
            style:--seq-level={0.4 + (0.6 * n.level) / 127}
          >{n.length * stepPx > 34 ? noteName(n.note) : ''}</div>
        {/if}
      {/each}
      {#if gridFocused && !editor.selection.size}
        <div class="seq-cell" style:left="{cursor.step * stepPx}px" style:top="{rowTop(cursor.note)}px" style:width="{stepPx}px" style:height="{ROW}px"></div>
      {/if}
      {#if drag?.kind === 'box'}
        <div
          class="seq-box"
          style:left="{Math.min(drag.from.step, drag.to.step) * stepPx}px"
          style:top="{rowTop(Math.max(drag.from.note, drag.to.note))}px"
          style:width="{(Math.abs(drag.to.step - drag.from.step) + 1) * stepPx}px"
          style:height="{(Math.abs(drag.to.note - drag.from.note) + 1) * ROW}px"
        ></div>
      {/if}
    </div>

    <div class="seq-lanes" bind:this={lanes}>
      <span class="seq-lane-label" title="Notes on each step, six at most">NOTES</span>
      <div class="seq-counts">
        {#each counts as c, i (i)}{#if c}<span class={['seq-count', { 'is-full': c >= VOICES }]} style:left="{i * stepPx}px" style:width="{stepPx}px">{c}</span>{/if}{/each}
      </div>
      <span class="seq-lane-label" title="Level of each note on MIDI OUT. The Kiwi-106 itself plays them all equally loud.">MIDI OUT</span>
      <StepLane label="MIDI OUT level" values={levels} color="var(--kiwi-blue-stripe)" height={54} {stepPx} text={(v) => String(Math.max(1, Math.round(v * 127)))} onset={setLevel} />
      <div class="seq-lane-label">{@render settingPicker()}</div>
      <StepLane
        label={setting.label}
        values={changes}
        base={val(setting.id) / settingMax}
        color={ACCENT}
        height={64}
        {stepPx}
        text={percent}
        onset={(step, v, gesture) => editor.setStep(setting.id, settingSteps(step), Math.round(v * settingMax), gesture)}
        onclear={(step, gesture) => editor.setStep(setting.id, settingSteps(step), null, gesture)}
      />
    </div>

    {#if headStep !== null}
      <div class={['seq-head', { 'is-recording': editor.recording }]} style:left="{KEYS_PX + headStep * stepPx}px" style:width="{stepPx}px"></div>
    {/if}
  </div>
</div>

<div
  class="seq-overview"
  role="scrollbar"
  aria-controls="seq-grid" aria-orientation="horizontal"
  aria-label="Part of the sequence shown"
  aria-valuenow={Math.round((scrollLeft / Math.max(1, gridPx)) * 100)}
  tabindex="-1"
  onpointerdown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), jump(e))}
  onpointermove={(e) => e.buttons && jump(e)}
>
  {#each editor.notes as n (n)}
    <span class="seq-overview-note" style:left="{(n.step / MAX_STEPS) * 100}%" style:width="{(n.length / MAX_STEPS) * 100}%" style:top="{((NOTE_MAX - n.note) / ROWS) * 100}%"></span>
  {/each}
  <span class="seq-overview-end" style:left="{(editor.length / MAX_STEPS) * 100}%"></span>
  {#if editor.playStep !== null}<span class="seq-overview-head" style:left="{(editor.playStep / MAX_STEPS) * 100}%"></span>{/if}
  <span class="seq-overview-view" style:left="{(scrollLeft / stepPx / MAX_STEPS) * 100}%" style:width="{Math.min(100, ((width - KEYS_PX) / stepPx / MAX_STEPS) * 100)}%"></span>
</div>

<style>
  .seq-roll {
    --seq-row-light: #2b2d33;
    --seq-row-dark: #1e1f23;
    --seq-row-in: #30333b;
    --seq-row-root: #454955;
    --seq-line: #101114;
    --seq-beat-line: #63656e;
    --seq-bar-line: #a9abb2;
    --seq-head: var(--kiwi-lit);
    --seq-z-side: 2;
    --seq-z-edge: 3;
    position: relative;
    height: clamp(420px, calc(100dvh - 430px), 760px);
    overflow: auto;
    overscroll-behavior: contain;
    border-radius: 3px;
    background: var(--kiwi-slot);
    box-shadow: inset 0 0 0 1px #000, 0 1px 0 rgb(255 255 255 / 0.18);
  }

  .seq-roll-in {
    position: relative;
    display: grid;
    grid-template-columns: var(--seq-keys) var(--seq-grid);
    width: max-content;
  }

  .seq-ruler,
  .seq-lanes {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    position: sticky;
    z-index: var(--seq-z-edge);
    background: var(--kiwi-slot);
  }

  .seq-ruler {
    top: 0;
    height: 22px;
    border-bottom: 1px solid #000;
  }

  .seq-lanes {
    bottom: 0;
    border-top: 2px solid #000;
    box-shadow: 0 -6px 10px rgb(0 0 0 / 0.45);
  }

  .seq-lanes > :global(*) {
    border-bottom: 1px solid #000;
  }

  .seq-corner,
  .seq-lane-label,
  .seq-keys {
    position: sticky;
    left: 0;
    z-index: var(--seq-z-side);
    background: var(--kiwi-slot);
  }

  .seq-lane-label {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: 0 5px;
    font: 700 9.5px/1.15 var(--font-print);
    letter-spacing: 0.04em;
    color: var(--kiwi-print-dim);
    box-shadow: 1px 0 0 #000;
  }

  .seq-ruler-steps,
  .seq-counts {
    position: relative;
    overflow: hidden;
  }

  .seq-counts {
    height: 17px;
  }

  .seq-ruler-step {
    position: absolute;
    bottom: 3px;
    padding-left: 4px;
    font: 10px/1 var(--font-print);
    color: var(--kiwi-print-dim);
  }

  .seq-ruler-step.is-bar {
    font-weight: 700;
    color: var(--kiwi-print);
  }

  .seq-count {
    position: absolute;
    top: 3px;
    font: 10px/1 var(--font-print);
    text-align: center;
    color: var(--kiwi-print-dim);
  }

  .seq-count.is-full {
    font-weight: 700;
    color: var(--seq-head);
  }

  .seq-keys {
    box-shadow: 1px 0 0 #000;
  }

  .seq-piano {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: 5px;
    font: 10px/1 var(--font-print);
    color: #222;
    background: linear-gradient(90deg, var(--kiwi-key-white-lo), var(--kiwi-key-white) 30%);
    border-bottom: 1px solid rgb(0 0 0 / 0.45);
    cursor: pointer;
    user-select: none;
  }

  .seq-piano.is-black {
    color: #aaa;
    background: linear-gradient(90deg, #050506, var(--kiwi-key-black) 30% 90%, #333337);
  }

  .seq-piano.is-down {
    background: var(--kiwi-btn-orange);
  }

  .seq-grid {
    position: relative;
    overflow: hidden;
    cursor: crosshair;
    touch-action: none;
    user-select: none;
    outline: none;
  }

  .seq-grid.is-selecting {
    cursor: default;
  }

  .seq-past {
    position: absolute;
    inset: 0 0 0 auto;
    background: rgb(0 0 0 / 0.62);
    border-left: 2px solid var(--kiwi-red);
    pointer-events: none;
  }

  .seq-note {
    position: absolute;
    overflow: hidden;
    padding: 0 5px;
    border-radius: 3px;
    font: 700 10.5px/17px var(--font-print);
    color: #17171a;
    background: color-mix(in srgb, var(--kiwi-btn-orange) calc(var(--seq-level) * 100%), #4a3115);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.4), inset -5px 0 0 rgb(0 0 0 / 0.18), 0 1px 2px #000;
    cursor: grab;
  }

  .seq-note.is-slide {
    border-radius: 0 3px 3px 0;
    border-left: 3px double #17171a;
  }

  .seq-note.is-chosen {
    outline: 2px solid var(--kiwi-print);
    outline-offset: -1px;
    z-index: var(--z-raised);
  }

  .seq-note.is-playing {
    background: var(--seq-head);
  }

  .seq-box,
  .seq-cell {
    position: absolute;
    border: 1px solid var(--kiwi-blue-stripe);
    background: color-mix(in srgb, var(--kiwi-blue-stripe) 20%, transparent);
    pointer-events: none;
  }

  .seq-head {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: var(--seq-z-edge);
    border-left: 2px solid var(--seq-head);
    background: color-mix(in srgb, var(--seq-head) 13%, transparent);
    pointer-events: none;
  }

  .seq-head.is-recording {
    border-color: var(--kiwi-led-on);
    background: color-mix(in srgb, var(--kiwi-led-on) 22%, transparent);
  }

  .seq-overview {
    position: relative;
    height: 32px;
    margin-top: 6px;
    overflow: hidden;
    border-radius: 3px;
    background: var(--kiwi-slot);
    box-shadow: inset 0 0 0 1px #000, 0 1px 0 rgb(255 255 255 / 0.18);
    cursor: pointer;
    touch-action: none;
  }

  .seq-overview > * {
    position: absolute;
    pointer-events: none;
  }

  .seq-overview-note {
    height: 2px;
    background: var(--kiwi-btn-orange);
  }

  .seq-overview-end,
  .seq-overview-head {
    inset-block: 0;
    border-left: 2px solid var(--kiwi-red);
  }

  .seq-overview-head {
    border-color: var(--kiwi-lit);
  }

  .seq-overview-view {
    inset-block: 0;
    border: 2px solid var(--kiwi-print-dim);
    border-radius: 3px;
    background: rgb(255 255 255 / 0.06);
  }

  @media (pointer: coarse) {
    .seq-overview {
      height: 44px;
    }
  }
</style>
