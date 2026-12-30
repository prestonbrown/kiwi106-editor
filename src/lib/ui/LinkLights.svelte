<script lang="ts">
  import { linkLights, TRAFFIC_MS } from '../connection';
  import { app } from '../state.svelte';

  interface Props {
    /** One under the other, each with its state in words. */
    words?: boolean;
  }
  let { words = false }: Props = $props();

  // Traffic is too busy to redraw on, so it is looked at on a timer.
  let seen = $state.raw({ now: 0, lastIn: -Infinity, lastOut: -Infinity });
  $effect(() => {
    const look = () => (seen = { now: performance.now(), lastIn: app.lastIn, lastOut: app.lastOut });
    look();
    const timer = setInterval(look, TRAFFIC_MS);
    return () => clearInterval(timer);
  });
  const lights = $derived(linkLights({ access: app.midiAccess, status: app.status, demo: app.demo, ...seen }));
</script>

<ul class={['link-lights', { 'is-words': words }]} aria-label="Connection lights">
  {#each lights as l (l.id)}
    <li class="link-light" data-state={l.state} title="{l.label}: {l.text}">
      <span class="link-light-lamp" aria-hidden="true"></span>{l.label}<span class={words ? 'link-light-words' : 'link-light-spoken'}><span class="link-light-spoken">: </span>{l.text}</span>
    </li>
  {/each}
</ul>

<style>
  .link-lights {
    display: flex;
    gap: 9px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 11px;
    color: var(--color-text-dim);
    white-space: nowrap;
  }

  .link-lights.is-words {
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
  }

  .is-words .link-light {
    gap: 8px;
  }

  .link-light-words {
    color: var(--color-text);
  }

  .link-light {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  /* The shape tells the states apart as well as the color: a ring is off, a square is broken. */
  .link-light-lamp {
    width: 8px;
    height: 8px;
    border: 1px solid var(--color-text-dim);
    border-radius: 50%;
  }

  [data-state='ok'] .link-light-lamp {
    border-color: var(--color-ok);
    background: var(--color-ok);
  }

  [data-state='wait'] .link-light-lamp {
    border-color: var(--color-warn);
    background: linear-gradient(90deg, var(--color-warn) 50%, transparent 50%);
  }

  [data-state='bad'] .link-light-lamp {
    border-color: var(--color-error);
    border-radius: 0;
    background: var(--color-error);
  }

  .link-light-spoken {
    position: absolute;
    overflow: hidden;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
  }
</style>
