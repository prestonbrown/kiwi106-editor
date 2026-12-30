<script lang="ts">
  import { block } from '../../arrange';
  import { getPatchName } from '../../protocol/patch';
  import { app } from '../../state.svelte';
  import { libraryJob } from '../libraryJob.svelte';
  import Led from '../panel/Led.svelte';
  import type { Desk } from './desk.svelte';
  import type { PatchDrag } from './drag.svelte';
  import { lit, type Spot, SYNTH } from './picking';

  // One line of the patch chart, or of the search results: number, LED name window, current-patch LED.
  interface Props {
    desk: Desk;
    drag: PatchDrag;
    spot: Spot;
    number: string;
    /** Results are picked up, never dropped on. */
    result?: boolean;
    onpick: (spot: Spot, e: MouseEvent) => void;
  }
  let { desk, drag, spot, number, result = false, onpick }: Props = $props();

  const patch = $derived(desk.at(spot));
  const synth = $derived(spot.source === SYNTH);
  const picked = $derived(desk.has(spot));
  const dropped = $derived(!result && synth && drag.over !== null && block(desk.picked.ids.size, drag.over).includes(spot.index));
  const name = $derived(patch ? getPatchName(patch) || '—' : '·');
  const parts = $derived(lit(name, result ? desk.query : ''));
</script>

<button
  class={[
    'library-slot',
    {
      'is-selected': picked,
      'is-pending': synth && app.library.changes.has(spot.index),
      'is-drop': dropped,
      'is-lifted': picked && drag.at !== null,
      'is-result': result,
    },
  ]}
  data-slot={spot.index}
  data-source={spot.source}
  data-drop={result ? 'no' : undefined}
  aria-pressed={picked}
  disabled={!!libraryJob.doing || app.jobRunning}
  onclick={(e) => onpick(spot, e)}
  onpointerdown={(e) => drag.down(e, spot)}
  oncontextmenu={(e) => e.preventDefault()}
>
  <span class="library-slot-num">{number}</span>
  <span class="library-slot-name kp-lcd">{parts[0]}{#if parts[1]}<mark class="library-slot-hit">{parts[1]}</mark>{/if}{parts[2]}</span>
  <Led on={synth && app.currentIndex === spot.index} />
</button>

<style>
  .library-slot {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 3px 6px 3px 4px;
    background: transparent;
    box-shadow: none;
    border-radius: 1px;
    color: var(--kiwi-print);
    text-align: left;
    /* A finger still scrolls the page up and down, and drags across. */
    touch-action: pan-y pinch-zoom;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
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
    background: color-mix(in srgb, var(--kiwi-btn-orange) 20%, transparent);
    box-shadow: inset 0 0 0 1px var(--kiwi-btn-orange);
    touch-action: none;
  }

  .library-slot.is-lifted {
    opacity: 0.42;
  }

  .library-slot.is-drop {
    background: color-mix(in srgb, var(--kiwi-readout-pattern) 18%, transparent);
    box-shadow: inset 0 0 0 1.5px var(--kiwi-readout-pattern);
  }

  .library-slot-num {
    font-family: var(--font-print);
    font-size: 10px;
    width: 16px;
    flex: none;
  }

  .library-slot.is-result .library-slot-num {
    font-size: 12px;
    width: 36px;
  }

  .library-slot-name {
    flex: 1;
    min-width: 0;
    font-size: 10.5px;
    padding: 3px 5px;
    border-radius: 2px;
    overflow: hidden;
    white-space: pre;
    text-overflow: ellipsis;
    box-shadow: inset 0 1px 3px #000;
  }

  .library-slot.is-pending .library-slot-name {
    color: var(--kiwi-ink-page2);
    text-shadow: 0 0 6px color-mix(in srgb, var(--kiwi-ink-page2) 50%, transparent);
  }

  .library-slot-hit {
    background: var(--mv-changed);
    color: var(--mv-key-ink);
    text-shadow: none;
    border-radius: 1px;
  }

  :global(.panel-shell-touch) .library-slot {
    position: relative;
    min-height: 40px;
    gap: 3px;
    padding: 1px 2px;
  }

  :global(.panel-shell-touch) .library-slot-num {
    align-self: flex-start;
    margin-top: 7px;
    font-size: 12px;
  }

  :global(.panel-shell-touch) .library-slot.is-result .library-slot-num {
    width: 32px;
  }

  /* A name too long for one line goes on to a second rather than being cut. */
  :global(.panel-shell-touch) .library-slot-name {
    padding: 10px 3px;
    font-size: 13px;
    line-height: 1.2;
    letter-spacing: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  /* Under the number, which leaves its width to the name. */
  :global(.panel-shell-touch) .library-slot :global(.led) {
    position: absolute;
    left: 6px;
    bottom: 7px;
    width: 6px;
    height: 6px;
  }
</style>
