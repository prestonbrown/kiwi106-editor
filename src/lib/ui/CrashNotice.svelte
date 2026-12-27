<script lang="ts">
  import { LINKS } from '../about';
  import { crash } from '../crash.svelte';

  /** The details, shown for copying by hand when the clipboard cannot be written. */
  let manual = $state('');
  let copied = $state(false);

  async function copy() {
    const text = crash.details();
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      manual = text;
    }
  }

  function dismiss() {
    crash.error = '';
    manual = '';
    copied = false;
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && crash.error && dismiss()} />

{#if crash.error}
  <div class="crash-notice" role="alert">
    <p class="crash-notice-text"><strong>Something went wrong.</strong> Reload the page if the editor stops responding.</p>
    <p class="crash-notice-hint">To report it, copy the details into a new issue at <span class="crash-notice-url">{LINKS.problem}</span></p>
    {#if manual}
      <textarea class="crash-notice-details" aria-label="Error details" readonly rows="6" value={manual} onfocus={(e) => e.currentTarget.select()}></textarea>
    {/if}
    <div class="crash-notice-row">
      <button class="is-primary" onclick={copy}>{copied ? 'Copied' : 'Copy details'}</button>
      <button onclick={dismiss}>Dismiss</button>
    </div>
  </div>
{/if}

<style>
  .crash-notice {
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: var(--z-overlay);
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(34em, calc(100vw - 32px));
    padding: 14px 18px;
    background: var(--color-bg);
    border: 2px solid var(--color-error);
    border-radius: var(--radius);
  }

  .crash-notice p {
    margin: 0;
  }

  .crash-notice-hint {
    color: var(--color-text-dim);
    font-size: 13px;
  }

  .crash-notice-url {
    user-select: all;
    word-break: break-all;
  }

  .crash-notice-details {
    font: 11px var(--font-mono);
    color: var(--color-text);
    background: var(--color-track);
  }

  .crash-notice-row {
    display: flex;
    gap: 10px;
  }

  @media (pointer: coarse) {
    .crash-notice button {
      min-width: 44px;
      min-height: 44px;
    }
  }
</style>
