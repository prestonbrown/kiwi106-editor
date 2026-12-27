<script lang="ts">
  import { dragBy, stepByKey, stepByWheel } from '../steps';
  import { def, max, val } from '../patchValues.svelte';
  import FlatValue from './FlatValue.svelte';
  import { newGesture } from './history';
  import { initial } from './initial';
  import { session } from './session.svelte';

  // A flat slide pot for one patch setting, with its value under it.
  interface Props {
    id: string;
    label: string;
    /** What the setting does to the sound: modulation from an LFO or envelope has that source's color. */
    tone?: 'plain' | 'lfo' | 'env';
    /** Shown instead of the number at zero. */
    zero?: string;
  }
  let { id, label, tone = 'plain', zero }: Props = $props();

  const value = $derived(val(id));
  const top = $derived(max(id));
  /** A setting with a handful of steps prints each one. */
  const stepped = $derived(top < 10);
  const name = $derived(`${def(id).section} ${label}`);

  let slot: HTMLDivElement;
  let field: FlatValue;
  let dragging = $state(false);
  let finger = 0;
  let lastY = 0;
  /** Where the drag has taken the value; past an end when the pointer is. */
  let pulled = 0;
  let drag = 0;

  function put(v: number, gesture?: number) {
    session.edit(id, v, gesture);
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || dragging) return;
    session.current = id;
    finger = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
    drag = newGesture();
    lastY = e.clientY;
    pulled = value;
    // A finger covers the cap, so it drags from wherever it lands instead of making the value jump.
    const grabs = e.pointerType === 'touch' && !stepped;
    if (grabs || (e.target as HTMLElement).closest('.mv-cap')) return;
    const r = slot.getBoundingClientRect();
    pulled = Math.max(0, Math.min(top, ((r.bottom - e.clientY) / r.height) * top));
    put(pulled, drag);
  }

  function move(e: PointerEvent) {
    if (!dragging || e.pointerId !== finger || e.clientY === lastY) return;
    pulled = dragBy(pulled, lastY - e.clientY, slot.clientHeight, top, session.isFine(e));
    lastY = e.clientY;
    put(pulled, drag);
  }

  function up(e: PointerEvent) {
    if (e.pointerId === finger) dragging = false;
  }

  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const next = stepByKey({ key: e.key, shiftKey: session.isFine(e) }, value, top);
    if (next !== null) put(next);
    else if (/^\d$/.test(e.key)) field.type(e.key);
    else if (e.key === 'Enter') field.type();
    else if (e.key === 'Delete' || e.key === 'Backspace') put(initial(id));
    else return;
    e.preventDefault();
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    put(stepByWheel({ deltaX: e.deltaX, deltaY: e.deltaY, shiftKey: session.isFine(e) }, value, top));
  }
</script>

<div class={['mv-fader', `mv-tone-${tone}`, { 'is-current': session.current === id }]} data-param={id}>
  <span class="mv-label">{label}</span>
  <div
    class={['mv-fader-body', { 'is-dragging': dragging, 'is-stepped': stepped }]}
    style:--mv-ticks={stepped ? top : 10}
    role="slider"
    tabindex="0"
    aria-label={name}
    aria-orientation="vertical"
    aria-valuemin={0}
    aria-valuemax={top}
    aria-valuenow={value}
    aria-valuetext={value === 0 && zero ? zero : undefined}
    title="{name}: {value} of {top}"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    ondblclick={() => put(initial(id))}
    onfocus={() => (session.current = id)}
    onkeydown={key}
    onwheel={wheel}
  >
    {#if stepped}
      {#each Array(top + 1) as _, i (i)}<span class="mv-step" style:--mv-at={i / top}>{i}</span>{/each}
    {/if}
    <div class="mv-slot" bind:this={slot} style:--mv-at={value / top}>
      <span class="mv-fill"></span>
      <span class="mv-cap"></span>
    </div>
  </div>
  <FlatValue bind:this={field} {id} {name} {zero} companion />
</div>
