<script lang="ts" generics="T extends string">
  import { PROBLEMS } from '../../connection';
  import { app } from '../../state.svelte';
  import ConnectBar from '../ConnectBar.svelte';
  import { about } from '../aboutState.svelte';
  import ConnectStatus from '../ConnectStatus.svelte';
  import KeptNotice from '../KeptNotice.svelte';
  import LinkLights from '../LinkLights.svelte';
  import { layout, VIEWS } from '../layout.svelte';
  import MenuButton from './MenuButton.svelte';

  // Title, pages, connection and view on one line. What is set once and left alone is in the two menus.
  interface Props {
    tabs: readonly T[];
    /** Pages for finding faults, listed in the View menu. */
    tools: readonly T[];
    tab: T;
    onpick: (tab: T) => void;
  }
  let { tabs, tools, tab, onpick }: Props = $props();
  const shown = $derived(tools.includes(tab) ? [...tabs, tab] : tabs);
</script>

<header class={['mv-header', { 'is-jupiter': layout.jupiter }]}>
  <h1 class="mv-title">Kiwi-106</h1>
  <nav class="mv-tabs" aria-label="Sections">
    {#each shown as t (t)}
      <button class={['mv-btn mv-btn-quiet mv-tab', { 'is-on': tab === t }]} aria-current={tab === t ? 'page' : undefined} onclick={() => onpick(t)}>{t}</button>
    {/each}
  </nav>
  <div class="mv-header-end">
    {#if app.status !== 'connected'}
      <button class="mv-btn mv-btn-lit" disabled={app.status === 'searching' || app.synthBusy || app.midiAccess === 'unavailable'} onclick={() => app.connect()}>Connect</button>
    {/if}
    <LinkLights />
    <MenuButton name="Connection">
      {#snippet label()}<span class="mv-spoken">Connection:</span><ConnectStatus brief />{#if app.clockFrom && app.clockBpm !== null}<span class="mv-clock">{app.clockBpm.toFixed(0)} BPM</span>{/if}<span class="mv-caret"></span>{/snippet}
      {#snippet children()}<ConnectBar menu />{/snippet}
    </MenuButton>
    <MenuButton name="View">
      {#snippet label()}View<span class="mv-caret"></span>{/snippet}
      {#snippet children(close)}
        <div class="mv-menu-list">
          {#each VIEWS as v (v.id)}
            <button class={['mv-btn mv-btn-quiet mv-menu-item', { 'is-on': layout.view === v.id }]} aria-pressed={layout.view === v.id} title={v.hint} onclick={() => layout.choose(v.id)}>{v.label}</button>
          {/each}
          <button class={['mv-btn mv-btn-quiet mv-menu-item mv-menu-apart', { 'is-on': layout.jupiter }]} aria-pressed={layout.jupiter} title="Show the Jupiter panel overlay" onclick={() => layout.toggleJupiter()}>Jupiter colors</button>
          <div class="mv-menu-group mv-menu-apart" role="group" aria-label="Tools">
            <span class="mv-menu-head" aria-hidden="true">Tools</span>
            {#each tools as t (t)}
              <button class={['mv-btn mv-btn-quiet mv-menu-item', { 'is-on': tab === t }]} aria-current={tab === t ? 'page' : undefined} onclick={() => (close(), onpick(t))}>{t}</button>
            {/each}
          </div>
          <button class="mv-btn mv-btn-quiet mv-menu-item mv-menu-apart" onclick={() => (close(), (about.open = true))}>About Kiwi-106 Editor</button>
        </div>
      {/snippet}
    </MenuButton>
    {#if tab === 'Patch'}
      <MenuButton name="Controls" iconOnly>
        {#snippet label()}ⓘ{/snippet}
        {#snippet children()}
        <div class="mv-help-list">
          <ul class="mv-only-coarse">
            <li>Slide up or down on a fader. Fine: a tenth of the movement.</li>
            <li>Tap a number to type it.</li>
            <li>Reset: the fader last touched, back to its new-patch value.</li>
            <li>Orange number: changed since the sound was loaded.</li>
          </ul>
          <ul class="mv-only-fine">
            <li>Drag, wheel or arrow keys: change. Hold Shift for fine.</li>
            <li>Type a number on any fader, then Enter or Tab.</li>
            <li>Double-click or Delete: back to the new-patch value.</li>
            <li>Orange number: changed since the sound was loaded.</li>
            <li>Ctrl+Z: undo. Ctrl+Shift+Z: redo. Ctrl+K or /: find.</li>
          </ul>
        </div>
        {/snippet}
      </MenuButton>
    {/if}
  </div>
</header>
<div class="mv-alerts">
  {#if app.error}<p class="mv-error" role="alert">{app.error}</p>{/if}
  {#if app.synthShared}<p class="mv-error" role="status">{PROBLEMS.synthShared}</p>{/if}
  <KeptNotice />
</div>
