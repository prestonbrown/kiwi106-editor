<script lang="ts">
  import { tick } from 'svelte';
  import { stepByKey, stepByWheel } from '../steps';
  import { max, val } from '../patchValues.svelte';
  import { parseEntry } from './entry';
  import { initial } from './initial';
  import { session } from './session.svelte';

  // A setting's number, which can be typed over. Orange once it differs from the loaded sound.
  interface Props {
    id: string;
    name: string;
    zero?: string;
    /** The number for a setting, when it is not the setting itself. */
    shown?: (v: number) => number;
    /** Sits under a fader, which takes the Tab stop and gets the focus back. */
    companion?: boolean;
  }
  let { id, name, zero, shown, companion = false }: Props = $props();

  const value = $derived(val(id));
  const text = $derived(value === 0 && zero ? zero : String(shown ? shown(value) : value));
  /** What is being typed; null when showing the setting. */
  let draft = $state<string | null>(null);
  let bad = $state(false);
  let input: HTMLInputElement;

  /** Starts typing, with the first digit already pressed or with the old number selected. */
  export async function type(first?: string) {
    draft = first ?? text;
    input.focus();
    await tick();
    if (first) input.setSelectionRange(1, 1);
    else selectAll();
  }

  const selectAll = () => input.setSelectionRange(0, input.value.length);

  function commit(): boolean {
    if (draft === null || draft === text) {
      draft = null;
      bad = false;
      return true;
    }
    const v = parseEntry(draft, max(id), shown);
    bad = v === null;
    if (v === null) return false;
    session.edit(id, v);
    draft = null;
    return true;
  }

  function leave() {
    if (companion) (input.closest('[data-param]')!.querySelector('[role=slider]') as HTMLElement).focus();
    else selectAll();
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      if (commit()) leave();
    } else if (e.key === 'Escape') {
      draft = null;
      bad = false;
      leave();
    } else if (!companion && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (commit()) session.edit(id, stepByKey({ key: e.key, shiftKey: session.isFine(e) }, val(id), max(id))!);
    } else return;
    e.preventDefault();
  }

  function blur() {
    if (!commit()) {
      draft = null;
      bad = false;
    }
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    draft = null;
    session.edit(id, stepByWheel({ deltaX: e.deltaX, deltaY: e.deltaY, shiftKey: session.isFine(e) }, value, max(id)));
  }
</script>

<input
  bind:this={input}
  class={['mv-value', { 'is-changed': session.changed(id), 'is-bad': bad }]}
  type="text"
  inputmode="numeric"
  autocomplete="off"
  spellcheck="false"
  tabindex={companion ? -1 : 0}
  aria-label="{name} value"
  aria-invalid={bad}
  data-typing={draft === null ? undefined : true}
  title={session.changed(id) ? `Loaded: ${shown ? shown(session.loadedValue(id)) : session.loadedValue(id)}` : `${name}: type a number`}
  value={draft ?? text}
  enterkeyhint="done"
  onfocus={() => {
    session.current = id;
    selectAll();
  }}
  oninput={(e) => {
    draft = e.currentTarget.value;
    bad = false;
  }}
  onkeydown={key}
  onblur={blur}
  onwheel={wheel}
  ondblclick={() => {
    if (companion) return;
    draft = null;
    session.edit(id, initial(id));
  }}
/>
