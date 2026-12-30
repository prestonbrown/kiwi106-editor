<script lang="ts">
  import { guardClose } from './lib/close';
  import { crash } from './lib/crash.svelte';
  import { inDesktopApp, inPlugin } from './lib/midi/ports';
  import { app } from './lib/state.svelte';
  import About from './lib/ui/About.svelte';
  import CrashNotice from './lib/ui/CrashNotice.svelte';
  import FirmwareDialog from './lib/ui/FirmwareDialog.svelte';
  import StartCard from './lib/ui/StartCard.svelte';
  import ConnectBar from './lib/ui/ConnectBar.svelte';
  import GlobalEditor from './lib/ui/GlobalEditor.svelte';
  import Library from './lib/ui/Library.svelte';
  import MidiLog from './lib/ui/MidiLog.svelte';
  import PatchToolbar from './lib/ui/PatchToolbar.svelte';
  import FrontPanel from './lib/ui/FrontPanel.svelte';
  import Diagnostics from './lib/ui/Diagnostics.svelte';
  import ModernHeader from './lib/ui/modern/ModernHeader.svelte';
  import SequencePage from './lib/ui/sequence/SequencePage.svelte';
  import { layout } from './lib/ui/layout.svelte';
  import { openDemo } from './lib/ui/openSound';

  const PAGES = ['Patch', 'Sequence', 'Library', 'Global'] as const;
  const TOOLS = ['Diagnostics', 'MIDI log'] as const;
  const TABS = [...PAGES, ...TOOLS];
  type Tab = (typeof TABS)[number];
  /** The pages the Modern view draws in its own materials, besides Patch. */
  const DRESSED: readonly Tab[] = ['Sequence', 'Library', 'Global'];
  let tab = $state<Tab>((new URLSearchParams(location.search).get('tab') as Tab) ?? 'Patch');

  const query = new URLSearchParams(location.search);
  if (query.has('demo')) void openDemo(query.get('sound'));

  if (inPlugin()) {
    void import('./lib/midi/plugin')
      .then(({ joinPlugin }) => (joinPlugin(app), app.connect()))
      .catch((e) => app.fail(e));
  }

  let closeHeld = $state.raw<((held: boolean) => void) | null>(null);
  if (inDesktopApp()) {
    void import('./lib/midi/tauri')
      .then(({ tauriBackend }) => guardClose(tauriBackend, () => app.prepareClose()))
      .then((held) => (closeHeld = held))
      .catch((e) => app.fail(e));
  }
  /** Leaving would drop the only copy of the synth's edit buffers, or library changes not on the synth. */
  const unsaved = $derived(app.savedBuffers !== null || app.library.unsaved);
  $effect(() => closeHeld?.(unsaved));
</script>

<svelte:window onbeforeunload={(e) => unsaved && e.preventDefault()} />

{#if layout.view === 'modern'}
  <ModernHeader tabs={PAGES} tools={TOOLS} {tab} onpick={(t) => (tab = t)} />
{:else}
  <header class="app-header">
    <h1 class="app-title">Kiwi-106 <span class="app-title-sub">editor</span></h1>
    <ConnectBar />
  </header>

  <nav class="app-tabs" aria-label="Sections">
    {#each TABS as t (t)}
      <button class={["app-tab", { "is-on": tab === t }]} onclick={() => (tab = t)}>{t}</button>
    {/each}
    {#if tab === 'Patch'}<div class="app-toolbar"><PatchToolbar /></div>{/if}
  </nav>
{/if}

<main class={['app-main', { 'is-modern': layout.view === 'modern', 'is-page': tab !== 'Patch', 'mv-page': layout.view === 'modern' && DRESSED.includes(tab) }]}>
  <svelte:boundary onerror={(e) => crash.report(e)}>
    {#if tab === 'Patch'}
      <!-- With no synth the controls change nothing that lasts: connecting reads the synth's sound afresh. -->
      {#if !app.client}<StartCard />{/if}
      <div class={{ 'app-inactive': !app.client }} inert={!app.client}>
        <FrontPanel onpage={(p) => (tab = p === 'global' ? 'Global' : 'Library')} />
      </div>
    {:else if tab === 'Sequence'}
      <SequencePage />
    {:else if tab === 'Library'}
      <Library />
    {:else if tab === 'Global'}
      <GlobalEditor />
    {:else if tab === 'Diagnostics'}
      <Diagnostics />
    {:else}
      <MidiLog />
    {/if}
    {#snippet failed(_, reset)}
      <p>This page could not be shown.</p>
      <button onclick={reset}>Try again</button>
    {/snippet}
  </svelte:boundary>
</main>

<About />
<FirmwareDialog />
<CrashNotice />

<style>
  .app-header {
    position: sticky;
    top: 0;
    z-index: var(--z-header);
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 10px 24px;
    background:
      var(--kiwi-grain),
      linear-gradient(180deg, #2c2829, #1c191a);
    border-bottom: 1px solid #000;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 4px 12px rgb(0 0 0 / 0.5);
    flex-wrap: wrap;
  }

  .app-title {
    margin: 0;
    font-family: var(--font-wordmark);
    font-size: 17px;
    font-weight: 900;
    letter-spacing: 0.1em;
    color: #fff;
  }

  .app-title-sub {
    font-family: var(--font-print);
    color: var(--kiwi-blue-stripe);
    font-weight: 700;
    font-size: 11px;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    margin-left: 6px;
  }

  .app-toolbar {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 16px;
    margin-left: 18px;
  }

  .app-tabs {
    align-items: center;
    flex-wrap: wrap;
    display: flex;
    gap: 6px;
    padding: 16px 24px 12px;
  }

  .app-tab {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    padding: 6px 16px;
  }

  .app-tab.is-on {
    --btn-face: var(--kiwi-btn-orange);
    --btn-edge: var(--kiwi-btn-orange-lo);
  }

  .app-main {
    padding: 4px 24px 40px;
  }

  /* The other pages have no bar of their own over them. */
  .app-main.is-modern.is-page {
    padding-top: var(--gap);
  }

  .app-inactive {
    opacity: 0.45;
  }

  .app-main.is-modern {
    padding: 0 var(--mv-page-x) var(--mv-gap);
  }

  @media (pointer: coarse) {
    .app-toolbar {
      flex-wrap: wrap;
    }

    .app-tab {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
