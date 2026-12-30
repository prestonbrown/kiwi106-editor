<script lang="ts">
  import { PROBLEMS } from '../connection';
  import { inDesktopApp } from '../midi/ports';
  import { app } from '../state.svelte';
  import { about } from './aboutState.svelte';
  import ClockMenu from './ClockMenu.svelte';
  import ConnectStatus from './ConnectStatus.svelte';
  import KeptNotice from './KeptNotice.svelte';
  import LinkLights from './LinkLights.svelte';
  import PortSelects from './PortSelects.svelte';

  interface Props {
    /** Stacked for a menu; the page around it shows the status and any kept edits. */
    menu?: boolean;
  }
  let { menu = false }: Props = $props();
  let showHelp = $state(false);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (showHelp = false)} />

<div class={['connect-bar', { 'is-menu': menu }]}>
  {#if !menu}<ConnectStatus /><LinkLights />{/if}

  <PortSelects />

  <button class="is-primary" disabled={app.status === 'searching' || app.waiting || app.synthBusy || app.midiAccess === 'unavailable'} onclick={() => app.connect()}>
    {app.waiting ? 'Waiting…' : app.status === 'connected' && !app.demo ? 'Reconnect' : 'Connect'}
  </button>
  <button disabled={app.waiting || app.synthBusy} onclick={() => app.connectDemo()}>{app.waiting ? 'Waiting…' : 'Demo synth'}</button>
  <ClockMenu />
  <button class="connect-bar-help-toggle" aria-expanded={showHelp} onclick={() => (showHelp = !showHelp)} title="Connection help">{menu ? 'Help' : 'ⓘ'}</button>
  {#if !menu}<button onclick={() => (about.open = true)}>About</button>{/if}

  {#if app.error}<span class="connect-bar-error">{app.error}</span>{/if}
  {#if app.synthShared}<span class="connect-bar-error">{PROBLEMS.synthShared}</span>{/if}
  {#if !menu}<KeptNotice />{/if}
</div>

{#if showHelp}
  <div class="connect-bar-help">
    <p>Connecting finds the Kiwi-106 on your MIDI ports.</p>
    <ul>
      <li>Leave ports on Any to try every pair, or pick the pair it is cabled to.</li>
      <li>Needs both MIDI cables: synth Out to interface In, and interface Out to synth In.</li>
      {#if !inDesktopApp()}<li>The browser asks once to use MIDI. Allow it.</li>{/if}
      <li>No answer: check that SysEx is on (Patch 1 (9) on the synth).</li>
      <li>Clock lets a drum machine set the tempo. Keep this page open while you use it.</li>
      <li>The demo synth lets you look around without a Kiwi-106.</li>
    </ul>
  </div>
{/if}

<style>
  .connect-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .connect-bar.is-menu {
    flex-direction: column;
    align-items: stretch;
  }

  .connect-bar-help-toggle {
    padding: 4px 9px;
  }

  .connect-bar-error {
    color: var(--color-error);
    font-size: 13px;
  }

  .connect-bar-help {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    padding: 8px 14px;
    font-size: 13px;
  }

  .connect-bar-help p {
    margin: 4px 0;
  }

  .connect-bar-help ul {
    margin: 4px 0;
    padding-left: 18px;
    color: var(--color-text-dim);
  }

  @media (pointer: coarse) {
    .connect-bar button {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
