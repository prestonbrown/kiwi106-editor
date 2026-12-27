<script lang="ts">
  import { def, max, val } from '../patchValues.svelte';
  import { clockByteToBpm } from '../../protocol/global';
  import type { ParamDef } from '../../protocol/patch';
  import { parseEntry } from './entry';
  import { findSettings, settingName } from './find';
  import { SEMITONES } from './shown';
  import { session } from './session.svelte';

  // Jumps to a setting by name, and sets it when a value follows: "cutoff 1350".
  const LIMIT = 8;
  let input: HTMLInputElement;
  let query = $state('');
  let open = $state(false);
  let pick = $state(0);
  let before: Element | null = null;

  const found = $derived(findSettings(query));
  const hits = $derived(found.hits.slice(0, LIMIT));
  const SHOWN: Record<string, (v: number) => number> = { patchTempo: clockByteToBpm, seqTranspose: SEMITONES };

  export function start() {
    if (document.activeElement !== input) before = document.activeElement;
    input.focus();
    input.select();
  }

  function shown(d: ParamDef, v: number): string {
    return d.options?.[v] ?? String(SHOWN[d.id]?.(v) ?? v);
  }

  /** The value the typed number would set, for a setting that takes one. */
  function typed(d: ParamDef): number | null {
    return found.value === null || d.options ? null : parseEntry(found.value, max(d.id), SHOWN[d.id]);
  }

  function go(d: ParamDef) {
    const v = typed(d);
    if (v !== null) session.edit(d.id, v);
    const box = document.querySelector<HTMLElement>(`[data-param="${d.id}"]`);
    const control = box?.matches('button, select') ? box : box?.querySelector<HTMLElement>('[role=slider], input:checked, input');
    close();
    if (!d.options) session.current = d.id;
    control?.focus();
  }

  function close() {
    open = false;
    query = '';
    pick = 0;
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && hits.length) pick = (pick + 1) % hits.length;
    else if (e.key === 'ArrowUp' && hits.length) pick = (pick + hits.length - 1) % hits.length;
    else if (e.key === 'Enter' && hits[pick]) go(hits[pick]);
    else if (e.key === 'Escape') {
      close();
      if (before instanceof HTMLElement && before !== document.body) before.focus();
      else input.blur();
    } else return;
    e.preventDefault();
  }
</script>

<div class="mv-find">
  <input
    bind:this={input}
    class="mv-find-input"
    type="text"
    role="combobox"
    aria-label="Find a setting"
    aria-expanded={open && hits.length > 0}
    aria-controls="mv-find-list"
    aria-activedescendant={open && hits[pick] ? `mv-find-${hits[pick].id}` : undefined}
    autocomplete="off"
    spellcheck="false"
    placeholder="Find: cutoff 1350"
    title="Find a setting (Ctrl+K or /)"
    bind:value={query}
    oninput={() => {
      open = true;
      pick = 0;
    }}
    onfocus={() => (open = true)}
    onblur={() => (open = false)}
    onkeydown={key}
  />
  <svg class="mv-icon mv-icon-bar mv-find-lens" viewBox="0 0 16 12" aria-hidden="true"><path d="M10.5 5 A4 4 0 1 1 2.5 5 A4 4 0 1 1 10.5 5 M9.5 8 L13.5 11.5" /></svg>
  <kbd class="mv-find-key">Ctrl K</kbd>
  {#if open && query.trim()}
    <ul id="mv-find-list" class="mv-find-list" role="listbox" aria-label="Settings">
      {#each hits as d, i (d.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id="mv-find-{d.id}"
          class={['mv-find-hit', { 'is-on': i === pick }]}
          role="option"
          aria-selected={i === pick}
          onpointerdown={(e) => e.preventDefault()}
          onclick={() => go(d)}
          onpointerenter={() => (pick = i)}
        >
          <span class="mv-find-section">{d.section}</span>
          <span>{settingName(def(d.id))}</span>
          <span class="mv-find-value">{shown(d, val(d.id)) + (typed(d) === null ? '' : ` → ${shown(d, typed(d)!)}`)}</span>
        </li>
      {:else}
        <li class="mv-find-none">No match</li>
      {/each}
    </ul>
  {/if}
</div>
