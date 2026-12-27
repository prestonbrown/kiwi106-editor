<script lang="ts">
  import { app, logTime } from '../state.svelte';
</script>

<section class="midi-log">
  <header class="midi-log-header">
    <h2>MIDI log</h2>
    <button onclick={() => (app.log = [])}>Clear</button>
  </header>
  <ol class="midi-log-list">
    {#each app.log.toReversed() as e, i (app.log.length - i)}
      <li class="midi-log-entry" data-dir={e.dir}>
        <span class="midi-log-time">{logTime(e)}</span>
        <span class="midi-log-dir">{e.dir === 'note' ? '·' : e.dir === 'in' ? '←' : '→'}</span>
        <span class="midi-log-text">{e.text}</span>
      </li>
    {/each}
  </ol>
</section>

<style>
  .midi-log {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }

  .midi-log-header {
    display: flex;
    align-items: center;
    gap: var(--gap);
  }

  .midi-log-list {
    list-style: none;
    margin: 0;
    padding: 8px;
    background: var(--color-track);
    border-radius: var(--radius);
    font-family: var(--font-mono);
    font-size: 12px;
    max-height: 70vh;
    overflow: auto;
  }

  .midi-log-entry {
    display: flex;
    gap: 10px;
    padding: 1px 0;
  }

  .midi-log-time,
  .midi-log-dir {
    color: var(--color-text-dim);
    flex: none;
  }

  .midi-log-entry[data-dir='in'] .midi-log-text {
    color: var(--color-ok);
  }

  .midi-log-entry[data-dir='out'] .midi-log-text {
    color: var(--color-accent);
  }

  .midi-log-text {
    word-break: break-all;
  }
</style>
