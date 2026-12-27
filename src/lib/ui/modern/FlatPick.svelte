<script lang="ts">
  import { def, val } from '../patchValues.svelte';
  import { session } from './session.svelte';

  // One choice of a few, all on show. Tab reaches the group, arrows move within it.
  interface Option {
    /** The setting's value for this key. */
    v: number;
    text?: string;
    /** Path drawn in a 16 x 9 box. */
    icon?: string;
    color?: 'cream' | 'orange' | 'blue' | 'green';
  }
  interface Props {
    id: string;
    name: string;
    options: Option[];
    columns?: number;
    small?: boolean;
    /** Has no effect with the other settings as they are. */
    idle?: boolean;
  }
  let { id, name, options, columns = options.length, small = false, idle = false }: Props = $props();

  const value = $derived(val(id));
  const full = (o: Option) => def(id).options?.[o.v] ?? o.text ?? '';
</script>

<div class={['mv-pick', { 'is-small': small, 'is-pair': small && options.length === 2, 'is-idle': idle }]} role="radiogroup" aria-label={name} data-param={id} style:--mv-columns={columns}>
  {#each options as o (o.v)}
    <label class={['mv-key', `mv-key-${o.color ?? 'cream'}`, { 'is-on': value === o.v }]} title="{name}: {full(o)}">
      <input class="mv-key-radio" type="radio" name="mv-{id}" value={o.v} checked={value === o.v} aria-label={full(o)} onchange={() => session.edit(id, o.v)} />
      {#if o.icon}<svg class="mv-icon" viewBox="0 0 16 9" aria-hidden="true"><path d={o.icon} /></svg>{:else}{o.text}{/if}
    </label>
  {/each}
</div>
