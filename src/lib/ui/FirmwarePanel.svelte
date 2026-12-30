<script lang="ts">
  // The part of the synth's panel to compare with the real one during a firmware update.
  import Led from './panel/Led.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import SevenSeg from './panel/SevenSeg.svelte';

  export type Lights = 'load' | 'boot' | 'program' | 'accepted';

  interface Props {
    lights: Lights;
    /** How much of the file has been sent, 0 to 1. */
    done?: number;
  }
  let { lights, done = 0 }: Props = $props();

  let tick = $state(0);
  $effect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => tick++, 350);
    return () => clearInterval(timer);
  });

  /** Each key with its name on the original panel, and on the overlay the editor draws. */
  const LEFT = [
    { name: 'KEY TRANSPOSE', overlay: 'KEY TRANS', color: 'orange' },
    { name: 'POLY 1', overlay: 'KEY MODE', color: 'white' },
    { name: 'POLY 2', overlay: 'KEY HOLD', color: 'white' },
  ] as const;
  const RIGHT = [
    { name: 'SAVE', overlay: 'ON / OFF' },
    { name: 'VERIFY', overlay: 'ARP MODE' },
    { name: 'LOAD', overlay: 'OCTAVE RANGE' },
  ] as const;

  const left = $derived(
    lights === 'boot' ? [tick % 2 === 0, tick % 2 === 0, false] : lights === 'program' ? [0, 1, 2].map((i) => tick % 3 === i) : [false, false, false],
  );
  const right = $derived([lights === 'accepted', lights === 'program', lights === 'load']);
  const groupA = $derived(lights === 'boot' || (lights === 'program' && done < 0.5));
  const groupB = $derived(lights === 'program' && done >= 0.5);

  const SAID = {
    load: 'only the LOAD light is on. All other lights and the number display are dark.',
    boot: 'KEY TRANSPOSE and POLY 1 flash, and GROUP A is lit. At the end GROUP B flashes once and both group lights go dark.',
    program: 'KEY TRANSPOSE, POLY 1 and POLY 2 count along, and the VERIFY light is on. GROUP A is lit for the first half, GROUP B for the second.',
    accepted: 'the only light on is SAVE.',
  } as const;
</script>

<figure class="firmware-panel">
  <div class="firmware-panel-face" inert aria-hidden="true">
    <div class="firmware-panel-keys">
      {#each LEFT as k, i (k.name)}
        <PanelButton color={k.color} led={left[i]} width={44} onclick={() => {}}>
          {#snippet bottom()}{k.name.split(' ')[0]}<br />{k.name.split(' ')[1]}<small>{k.overlay}</small>{/snippet}
        </PanelButton>
      {/each}
    </div>
    <div class="firmware-panel-middle">
      <div class="firmware-panel-groups">
        <span><Led on={groupA} /> GROUP A</span>
        <span><Led on={groupB} color="green" /> GROUP B</span>
      </div>
      <SevenSeg text="  " />
    </div>
    <div class="firmware-panel-keys">
      {#each RIGHT as k, i (k.name)}
        <div class={{ 'firmware-panel-hold': lights === 'load' && k.name === 'LOAD' }}>
          <PanelButton color="orange" led={right[i]} width={58} onclick={() => {}}>
            {#snippet bottom()}{k.name}<small>{k.overlay}</small>{/snippet}
          </PanelButton>
        </div>
      {/each}
    </div>
  </div>
  <figcaption>You should see: {SAID[lights]} <span>Small print: the names on the Kiwi overlay.</span></figcaption>
</figure>

<style>
  .firmware-panel {
    width: 100%;
    margin: 0;
  }

  .firmware-panel-face {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px;
    border-radius: var(--radius);
    background: var(--kiwi-slot);
  }

  .firmware-panel-keys {
    display: flex;
    align-items: flex-start;
    gap: 6px;
  }

  .firmware-panel-keys small {
    display: block;
    margin-top: 3px;
    font-size: 7px;
    color: var(--kiwi-print-dim);
  }

  .firmware-panel-hold {
    border-radius: var(--radius);
    outline: 2px solid var(--color-accent);
    outline-offset: 4px;
  }

  .firmware-panel-middle {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 9.5px;
  }

  .firmware-panel-groups {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .firmware-panel-groups span {
    display: flex;
    align-items: center;
    gap: 7px;
    white-space: nowrap;
  }

  .firmware-panel figcaption {
    margin-top: 8px;
    font-size: 13px;
  }

  .firmware-panel figcaption span {
    display: block;
    color: var(--color-text-dim);
    font-size: 12px;
  }
</style>
