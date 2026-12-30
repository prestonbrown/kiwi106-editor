<script lang="ts">
  import { STORED, STORED_KINDS, slotLabel, type StoredKind } from '../protocol/backup';
  import { backupJob } from './backup.svelte';
  import { Confirm } from './confirm.svelte';

  const LABEL: Record<StoredKind, string> = { patch: 'Patches', pattern: 'Patterns', sequence: 'Sequences' };
  const replace = new Confirm();
  let chosen = $state<Record<StoredKind, boolean>>({ patch: true, pattern: true, sequence: true });

  const backup = $derived(backupJob.opened?.backup);
  const kinds = $derived(STORED_KINDS.filter((k) => chosen[k] && backup?.[k].size));
  const names = $derived(
    backup
      ? STORED_KINDS.flatMap((kind) =>
          [...backup[kind]].map(([index, data]) => ({ slot: slotLabel(kind, index), name: STORED[kind].name(data) })),
        ).filter((n) => n.name)
      : [],
  );
</script>

{#if backup}
  <section class="backup-box" aria-label="Restore">
    <span class="kp-legend">{backupJob.opened?.name}</span>
    <div class="backup-row">
      {#each STORED_KINDS as kind (kind)}
        <label class="backup-choice">
          <input type="checkbox" bind:checked={chosen[kind]} disabled={!backup[kind].size || !!backupJob.doing} onchange={() => replace.disarm()} />
          {LABEL[kind]} ({backup[kind].size})
        </label>
      {/each}
    </div>
    {#if names.length}
      <details>
        <summary class="backup-choice">Names</summary>
        <ul class="backup-list">
          {#each names as n (n.slot)}
            <li>{n.slot}: {n.name}</li>
          {/each}
        </ul>
      </details>
    {/if}
    <span class="backup-warn">Replaces the stored sounds on the synth.</span>
    <div class="backup-row">
      <button class="kp-strip-key" disabled={!backupJob.canRun || !kinds.length} onclick={() => replace.press(backup) && backupJob.restore(kinds)}>
        {replace.armed(backup) ? 'PRESS AGAIN' : 'RESTORE'}
      </button>
      <button class="kp-strip-key" disabled={!!backupJob.doing} onclick={() => backupJob.close()}>CLOSE</button>
    </div>
  </section>
{/if}

{#if backupJob.report}
  <section class="backup-box" role="status">
    <span class={['backup-text', { 'is-bad': backupJob.report.bad }]}>{backupJob.report.text}</span>
    {#each backupJob.report.slots as list (list.title)}
      <span class="kp-legend">{list.title}</span>
      <ul class="backup-list">
        {#each list.names as name (name)}
          <li>{name}</li>
        {/each}
      </ul>
    {/each}
    <div class="backup-row">
      {#if backupJob.made}
        <button class="kp-strip-key" onclick={() => backupJob.made && backupJob.save(backupJob.made)}>SAVE AGAIN</button>
        {#if backupJob.made.settings}
          <button class="kp-strip-key" onclick={() => backupJob.made?.settings && backupJob.save(backupJob.made.settings)}>SAVE SETTINGS .TXT</button>
        {/if}
      {/if}
      <button class="kp-strip-key" onclick={() => (backupJob.report = null)}>OK</button>
    </div>
  </section>
{/if}

<style>
  .backup-box {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    margin: 0 8px 14px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 2px;
    font-family: var(--font-print);
    font-size: 13px;
    color: var(--color-text);
  }

  .backup-row {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
  }

  .backup-choice {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }

  .backup-list {
    max-height: 160px;
    overflow: auto;
    margin: 0;
    padding-left: 18px;
    color: var(--color-text-dim);
    font-size: 12px;
  }

  .backup-warn {
    color: var(--color-warn);
  }

  .backup-text {
    white-space: pre-line;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .backup-text.is-bad {
    color: var(--color-error);
  }

  :global(.panel-shell-touch) .backup-choice {
    min-height: var(--panel-touch);
  }

  :global(.panel-shell-touch) .backup-choice input {
    width: 22px;
    height: 22px;
  }
</style>
