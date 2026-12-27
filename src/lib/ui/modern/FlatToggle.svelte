<script lang="ts">
  import { val } from '../patchValues.svelte';
  import { session } from './session.svelte';

  // An on/off key with the synth's red LED.
  interface Props {
    id: string;
    name: string;
    text?: string;
    icon?: string;
  }
  let { id, name, text, icon }: Props = $props();
  const on = $derived(val(id) === 1);
</script>

<button class={['mv-toggle', { 'is-on': on }]} data-param={id} aria-pressed={on} aria-label={name} title={name} onclick={() => session.edit(id, on ? 0 : 1)}>
  <span class="mv-led"></span>
  {#if icon}<svg class="mv-icon" viewBox="0 0 16 9" aria-hidden="true"><path d={icon} /></svg>{/if}{text}
</button>
