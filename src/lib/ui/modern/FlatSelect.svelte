<script lang="ts">
  import { def, val } from '../patchValues.svelte';
  import { session } from './session.svelte';

  interface Props {
    id: string;
    name: string;
  }
  let { id, name }: Props = $props();
</script>

<select class={['mv-select', { 'is-changed': session.changed(id) }]} data-param={id} aria-label={name} title={name} value={val(id)} onchange={(e) => session.edit(id, +e.currentTarget.value)}>
  {#each def(id).options! as o, i (i)}<option value={i}>{o}</option>{/each}
</select>
