<script lang="ts">
  import { newGesture } from '../modern/history';

  // One bar per step, drawn by dragging across them.
  interface Props {
    label: string;
    /** 0 to 1 by step; null where there is nothing to show. */
    values: readonly (number | null)[];
    /** 0 to 1: drawn as a line, the value of steps without their own. */
    base?: number;
    color: string;
    height: number;
    stepPx: number;
    /** The value as text, shown while dragging. */
    text: (value: number) => string;
    onset: (step: number, value: number, gesture: number) => void;
    onclear?: (step: number, gesture: number) => void;
  }
  let { label, values, base, color, height, stepPx, text, onset, onclear }: Props = $props();

  const EDGE = 4;
  let gesture = 0;
  /** When and where the last press was: the two of a double-click are one change to undo. */
  let pressed = { at: -Infinity, step: -1 };
  const DOUBLE_MS = 500;
  let dragging = $state<{ step: number; value: number } | null>(null);
  let pointer = -1;
  let focused = $state(0);

  function at(e: PointerEvent | MouseEvent): { step: number; value: number } {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const scale = r.height / height;
    return {
      step: Math.max(0, Math.min(values.length - 1, Math.floor((e.clientX - r.left) / scale / stepPx))),
      value: Math.max(0, Math.min(1, 1 - (e.clientY - r.top - EDGE) / (r.height - 2 * EDGE))),
    };
  }

  function draw(e: PointerEvent) {
    const p = at(e);
    const from = dragging?.step ?? p.step;
    const by = Math.sign(p.step - from);
    // A quick drag skips steps between two events.
    for (let s = from; ; s += by) {
      onset(s, p.value, gesture);
      if (s === p.step) break;
    }
    dragging = p;
  }

  function down(e: PointerEvent) {
    if (e.button === 2 || dragging) return;
    pointer = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { step } = at(e);
    if (step !== pressed.step || e.timeStamp - pressed.at > DOUBLE_MS) gesture = newGesture();
    pressed = { at: e.timeStamp, step };
    draw(e);
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') focused = Math.max(0, Math.min(values.length - 1, focused + (e.key === 'ArrowRight' ? 1 : -1)));
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') onset(focused, Math.max(0, Math.min(1, (values[focused] ?? base ?? 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.01 : 0.05))), newGesture());
    else if ((e.key === 'Delete' || e.key === 'Backspace') && onclear) onclear(focused, newGesture());
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div
  class="seq-lane"
  style:height="{height}px"
  style:--seq-lane-color={color}
  role="slider"
  tabindex="0"
  aria-label="{label}, step {focused + 1}"
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={Math.round((values[focused] ?? base ?? 0) * 100)}
  aria-valuetext={values[focused] === null ? 'not set' : text(values[focused] ?? 0)}
  onpointerdown={down}
  onpointermove={(e) => dragging && e.pointerId === pointer && draw(e)}
  onpointerup={(e) => e.pointerId === pointer && (dragging = null)}
  onpointercancel={(e) => e.pointerId === pointer && (dragging = null)}
  oncontextmenu={(e) => (e.preventDefault(), onclear?.(at(e).step, newGesture()))}
  ondblclick={(e) => onclear?.(at(e).step, gesture)}
  onkeydown={key}
>
  {#if base !== undefined}<span class="seq-lane-base" style:bottom="{EDGE + base * (height - 2 * EDGE)}px"></span>{/if}
  {#each values as v, i (i)}
    {#if v !== null}<span class="seq-lane-bar" style:left="{i * stepPx + 2}px" style:width="{Math.max(3, stepPx - 4)}px" style:height="{EDGE + v * (height - 2 * EDGE)}px"></span>{/if}
  {/each}
  <span class="seq-lane-focus" style:left="{focused * stepPx}px" style:width="{stepPx}px"></span>
  {#if dragging}<span class="seq-lane-text" style:left="{dragging.step * stepPx}px">{text(dragging.value)}</span>{/if}
</div>

<style>
  .seq-lane {
    position: relative;
    cursor: ns-resize;
    touch-action: none;
    user-select: none;
    outline: none;
  }

  .seq-lane-bar {
    position: absolute;
    bottom: 0;
    border-radius: 2px 2px 0 0;
    background: linear-gradient(180deg, color-mix(in srgb, var(--seq-lane-color) 70%, #fff), var(--seq-lane-color) 5px, color-mix(in srgb, var(--seq-lane-color) 55%, #000));
    pointer-events: none;
  }

  .seq-lane-base {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px dashed color-mix(in srgb, var(--seq-lane-color) 65%, transparent);
    pointer-events: none;
  }

  .seq-lane-focus {
    display: none;
    position: absolute;
    inset-block: 0;
    outline: 1px solid var(--kiwi-blue-stripe);
    pointer-events: none;
  }

  .seq-lane:focus-visible .seq-lane-focus {
    display: block;
  }

  .seq-lane-text {
    position: absolute;
    top: 3px;
    padding: 2px 6px;
    border-radius: 2px;
    font: 700 11px/1.2 var(--font-mono);
    color: var(--kiwi-seg-on);
    background: var(--kiwi-seg-bg);
    z-index: var(--z-raised);
    pointer-events: none;
    white-space: nowrap;
  }
</style>
