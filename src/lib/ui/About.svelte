<script lang="ts">
  import { APP_NAME, LICENSE, LINKS, NOTICE, VERSION } from '../about';
  import { about } from './aboutState.svelte';
  import { inDesktopApp } from '../midi/ports';

  // The desktop app's window opens no other pages, so there the addresses are shown to be copied.
  const desktop = inDesktopApp();
  const links = [
    { text: 'Report a problem', url: LINKS.problem },
    { text: 'Source code', url: LINKS.source },
  ];
  let dialog: HTMLDialogElement;

  $effect(() => {
    if (about.open && !dialog.open) dialog.showModal();
    else if (!about.open && dialog.open) dialog.close();
  });
</script>

<!-- A press on the backdrop lands on the dialog itself. Escape closes it without help. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} class="about-dialog" aria-labelledby="about-title" onclose={() => (about.open = false)} onclick={(e) => e.target === dialog && dialog.close()}>
  <div class="about-body">
    <h2 id="about-title">{APP_NAME}</h2>
    <p>Version {VERSION}</p>
    <p>{NOTICE}</p>
    <p>License: {LICENSE}</p>
    <ul class="about-links">
      {#each links as l (l.url)}
        <li>
          {#if desktop}
            {l.text}: <span class="about-url">{l.url}</span>
          {:else}
            <a href={l.url} target="_blank" rel="noopener noreferrer">{l.text}</a>
          {/if}
        </li>
      {/each}
    </ul>
    <button class="is-primary" onclick={() => dialog.close()}>Close</button>
  </div>
</dialog>

<style>
  .about-dialog {
    max-width: min(26em, 92vw);
    padding: 0;
    background: var(--color-panel);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
  }

  .about-dialog::backdrop {
    background: rgb(0 0 0 / 0.6);
  }

  .about-body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 20px 24px;
  }

  .about-body p {
    margin: 0;
  }

  .about-links {
    margin: 0;
    padding: 0;
    list-style: none;
    line-height: 1.9;
  }

  .about-links a {
    color: var(--color-accent);
  }

  .about-url {
    user-select: all;
    word-break: break-all;
  }

  @media (pointer: coarse) {
    .about-body button,
    .about-links a {
      min-width: 44px;
      min-height: 44px;
      display: inline-flex;
      align-items: center;
    }
  }
</style>
