<script lang="ts">
  import { untrack } from 'svelte';
  import { HeldKeys, releaseOutside } from './heldKeys.svelte';

  // The Juno-106's 61 keys, C to C. Playing sends MIDI notes so a patch can be auditioned.
  interface Props {
    lowNote?: number;
    keys?: number;
    /** Prints the octave on each C. */
    marks?: boolean;
    noteOn: (note: number) => void;
    noteOff: (note: number) => void;
  }
  let { lowNote = 36, keys = 61, marks = false, noteOn, noteOff }: Props = $props();

  const BLACK = new Set([1, 3, 6, 8, 10]);
  const notes = $derived(Array.from({ length: keys }, (_, i) => lowNote + i));
  const whites = $derived(notes.filter((n) => !BLACK.has(n % 12)));
  const held = new HeldKeys((n) => noteOn(n), (n) => noteOff(n));
  $effect(() => releaseOutside(held, { window, document }));

  // Another range puts other keys under the fingers.
  $effect(() => {
    void [lowNote, keys];
    untrack(() => held.releaseAll());
  });

  function down(e: PointerEvent, n: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    // A finger is tied to the key it lands on until this lets it slide to the others.
    const key = e.currentTarget as HTMLElement;
    if (key.hasPointerCapture(e.pointerId)) key.releasePointerCapture(e.pointerId);
    held.press(e.pointerId, n);
  }

  function enter(e: PointerEvent, n: number) {
    // A mouse button let go outside the window is only seen once the pointer is back.
    if (e.buttons === 0) held.lift(e.pointerId);
    else held.slide(e.pointerId, n);
  }

  // Black keys sit off-center over the gap between two whites: the outer ones of each group lean outward.
  const LEAN: Record<number, number> = { 1: -0.4, 3: -0.2, 6: -0.44, 8: -0.31, 10: -0.18 };

  /** Left edge of a black key, in white-key widths. */
  function blackOffset(n: number): number {
    return whites.filter((w) => w < n).length + LEAN[n % 12];
  }
</script>

<div class="keyboard" style:--white-count={whites.length} role="group" aria-label="Keyboard">
  {#each whites as n (n)}
    <button
      class={['keyboard-white', { 'is-down': held.down.has(n) }]}
      aria-label="Note {n}"
      tabindex="-1"
      onpointerdown={(e) => down(e, n)}
      onpointerenter={(e) => enter(e, n)}
      onpointerleave={(e) => held.slide(e.pointerId, null)}
    >{#if marks && n % 12 === 0}<span class="keyboard-mark">C{n / 12 - 1}</span>{/if}</button>
  {/each}
  {#each notes.filter((n) => BLACK.has(n % 12)) as n (n)}
    <button
      class={['keyboard-black', { 'is-down': held.down.has(n) }]}
      style:left="calc({blackOffset(n)} * 100% / var(--white-count))"
      aria-label="Note {n}"
      tabindex="-1"
      onpointerdown={(e) => down(e, n)}
      onpointerenter={(e) => enter(e, n)}
      onpointerleave={(e) => held.slide(e.pointerId, null)}
    ></button>
  {/each}
</div>

<style>
  .keyboard {
    position: relative;
    display: flex;
    height: 100%;
    background: #0a0a0b;
    touch-action: none;
    user-select: none;
  }

  /* Recess shadow the panel lip casts on the backs of the keys */
  .keyboard::after {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 16px;
    background: linear-gradient(180deg, rgb(0 0 0 / 0.6), transparent);
    pointer-events: none;
    z-index: var(--z-raised);
  }

  .keyboard-white {
    flex: 1;
    height: 100%;
    margin: 0 0.75px;
    padding: 0;
    border-radius: 0 0 3px 3px;
    background:
      linear-gradient(90deg, rgb(255 255 255 / 0.9) 0, transparent 5%, transparent 93%, rgb(0 0 0 / 0.13) 100%),
      linear-gradient(180deg, #dcdbd8 0%, var(--kiwi-key-white) 12%, #fbfbfa 60%, var(--kiwi-key-white) 95%, #cfcdc8 97.5%, #a9a7a2 100%);
    box-shadow: 0 3px 4px rgb(0 0 0 / 0.7);
    transform-origin: top;
    transition: transform 40ms;
  }

  .keyboard-white:active:not(:disabled),
  .keyboard-white.is-down {
    transform: perspective(700px) rotateX(-1.6deg);
    background:
      linear-gradient(90deg, rgb(0 0 0 / 0.22) 0, transparent 9%, transparent 91%, rgb(0 0 0 / 0.22) 100%),
      linear-gradient(180deg, #c4c3bf 0%, #e6e5e1 14%, #eeedea 96%, #bfbdb8 100%);
    box-shadow: 0 1px 1px rgb(0 0 0 / 0.7);
  }

  .keyboard-mark {
    position: absolute;
    inset: auto 0 6px;
    color: var(--kiwi-key-black);
    font-size: 11px;
    text-align: center;
    pointer-events: none;
  }

  /* Glossy sharp: side walls, a lit top face and a sloped front */
  .keyboard-black {
    position: absolute;
    top: 0;
    width: calc(100% / var(--white-count) * 0.6);
    height: 67%;
    padding: 0;
    border-radius: 1px 1px 3px 3px;
    background: linear-gradient(90deg, #3a3b40 0, #0b0b0d 14%, #08080a 86%, #2b2c30 100%);
    box-shadow:
      0 0 0 0.5px #000,
      3px 5px 5px rgb(0 0 0 / 0.55);
    z-index: var(--z-raised);
    transform-origin: top;
    transition: transform 40ms;
  }

  .keyboard-black::before {
    content: '';
    position: absolute;
    inset: 0 14% 9%;
    border-radius: 0 0 3px 3px;
    background:
      linear-gradient(90deg, rgb(255 255 255 / 0.2) 0, transparent 18%, transparent 80%, rgb(255 255 255 / 0.08) 100%),
      linear-gradient(180deg, #08080a 0%, #131418 45%, #1b1c21 86%, #45474f 97%, #8d8f96 100%);
  }

  .keyboard-black::after {
    content: '';
    position: absolute;
    inset: 91% 10% 1%;
    background: linear-gradient(180deg, #3a3b41, #141417);
    border-radius: 0 0 2px 2px;
  }

  .keyboard-black:active:not(:disabled),
  .keyboard-black.is-down {
    transform: perspective(700px) rotateX(-2.2deg);
    box-shadow:
      0 0 0 0.5px #000,
      1px 2px 2px rgb(0 0 0 / 0.6);
  }
</style>
