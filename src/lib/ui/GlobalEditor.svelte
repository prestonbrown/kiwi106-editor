<script lang="ts">
  import { app } from '../state.svelte';
  import { clockByteToBpm } from '../protocol/global';
  import { set, toggle, val } from './globalValues.svelte';
  import Fader from './panel/Fader.svelte';
  import Led from './panel/Led.svelte';
  import OptionKeys from './panel/OptionKeys.svelte';
  import PanelBoard from './panel/PanelBoard.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import PanelSection from './panel/PanelSection.svelte';
  import PanelShell from './panel/PanelShell.svelte';
  import PanelSwitch from './panel/PanelSwitch.svelte';
  import Stepper from './panel/Stepper.svelte';

  const RX_TX = ['OFF', 'RX', 'TX', 'RX<br>+TX'];
</script>

<PanelShell designWidth={1500} flows>
  {#snippet strip()}
    <span class="kp-strip-legend">PAGE 5 · GLOBAL</span>
    <span class="kp-strip-spacer"></span>
    <button class="kp-strip-key" disabled={!app.client} onclick={() => app.loadGlobals().catch((e) => app.fail(e))}>RELOAD</button>
  {/snippet}

  <PanelBoard>
    {#if !app.globalsLoaded}
      <p class="global-empty">Connect to the Kiwi-106 to read its global settings.</p>
    {:else}
      <div class="global-grid">
        <PanelSection title="MIDI">
          <Stepper label="In ch" value={val('midiChannelIn')} max={15} onchange={set('midiChannelIn')} display={(v) => String(v + 1)} />
          <PanelButton color="orange" led={val('omni') === 1} onclick={toggle('omni')} width={36}>
            {#snippet top()}OMNI{/snippet}
          </PanelButton>
          <Stepper label="Out ch" value={val('midiChannelOut')} max={15} onchange={set('midiChannelOut')} display={(v) => String(v + 1)} />
          <Stepper label="Seq out ch" value={val('seqChannelOut')} max={15} onchange={set('seqChannelOut')} display={(v) => String(v + 1)} />
          <Stepper label="Device ID" value={val('deviceId')} max={15} onchange={set('deviceId')} display={(v) => String(v + 1)} />
        </PanelSection>

        <PanelSection title="MIDI FILTERS">
          <OptionKeys label="CONTROL CHANGE" options={RX_TX} value={val('midiCc')} onchange={set('midiCc')} />
          <OptionKeys label="PROGRAM CHANGE" options={RX_TX} value={val('programChange')} onchange={set('programChange')} />
          <PanelButton color="orange" led={val('sysex') === 1} onclick={toggle('sysex')} width={40}>
            {#snippet top()}<span style:color="var(--kiwi-ink-page4)">SYSEX</span>{/snippet}
          </PanelButton>
          <OptionKeys label="SOFT THRU" options={['STOP<br>ALL', 'PASS<br>ALL', 'NON<br>CC', 'STOP<br>USED']} value={val('softThrough')} onchange={set('softThrough')} width={40} />
        </PanelSection>

        <PanelSection title="CLOCK">
          <OptionKeys label="MASTER CLOCK" options={['INT', 'MIDI', 'STEP', '24<br>PPQN', '48<br>PPQN']} value={val('clockSource')} onchange={set('clockSource')} color="orange" />
          <Stepper label="Tempo" value={val('clockRate')} max={255} onchange={set('clockRate')} digits={3} display={(v) => clockByteToBpm(v).toFixed(0)} legend={() => 'BPM'} />
          <PanelButton led={val('clockOut') === 1} onclick={toggle('clockOut')} width={40}>
            {#snippet top()}SEND<br />CLOCK{/snippet}
          </PanelButton>
        </PanelSection>

        <PanelSection title="KEYBOARD">
          <Fader label="VELOCITY" value={val('internalVelocity')} max={127} onchange={set('internalVelocity')} />
          <Fader label="MOD<br>WHEEL" value={val('mwLevel')} max={127} onchange={set('mwLevel')} />
          <Fader label="AFTER<br>TOUCH" value={val('atLevel')} max={127} onchange={set('atLevel')} />
          <Fader label="FINE<br>TUNE" value={val('internalTune')} max={127} onchange={set('internalTune')} />
          <PanelButton led={val('internalTune') === 0} onclick={() => set('internalTune')(0)} width={40} title="Tune with the knob on the back">
            {#snippet top()}REAR<br />KNOB{/snippet}
          </PanelButton>
          <PanelButton led={val('keyTransposeDisable') === 0} onclick={toggle('keyTransposeDisable')} width={40} title="Key transpose enabled">
            {#snippet top()}KEY<br />TRANS{/snippet}
          </PanelButton>
          <PanelSwitch up={val('pedalPolarity') === 0} title="Hold pedal polarity" onchange={(up) => set('pedalPolarity')(up ? 0 : 1)}>
            {#snippet upLabel()}PEDAL<br />N/O{/snippet}
            {#snippet downLabel()}N/C{/snippet}
          </PanelSwitch>
        </PanelSection>

        <PanelSection title="PATTERN">
          <Fader label="LEVEL" value={val('patternLevel')} max={4095} onchange={set('patternLevel')} />
          <PanelButton color="blue" led={val('patternVcf') === 1} onclick={toggle('patternVcf')} width={36}>
            {#snippet top()}VCF{/snippet}
          </PanelButton>
          <PanelButton color="blue" led={val('patternVca') === 1} onclick={toggle('patternVca')} width={36}>
            {#snippet top()}VCA{/snippet}
          </PanelButton>
          <PanelSwitch up={val('patternClock') === 0} title="Pattern clock source" onchange={(up) => set('patternClock')(up ? 0 : 1)}>
            {#snippet upLabel()}ARP{/snippet}
            {#snippet downLabel()}SEQ{/snippet}
          </PanelSwitch>
        </PanelSection>

        <PanelSection title="DISPLAY">
          <PanelButton led={val('clockDisplay') === 1} onclick={toggle('clockDisplay')} width={40}>
            {#snippet top()}CLOCK{/snippet}
          </PanelButton>
          <PanelButton led={val('scrollDisplay') === 1} onclick={toggle('scrollDisplay')} width={40}>
            {#snippet top()}SCROLL{/snippet}
          </PanelButton>
          <div class="kp-group" title="Set by the switch on the rear panel">
            <span class="kp-legend">MEMORY<br />PROTECT</span>
            <Led on={val('memoryUnprotected') === 0} />
            <span class="kp-legend kp-tiny">{val('memoryUnprotected') === 0 ? 'ON' : 'OFF'}</span>
          </div>
        </PanelSection>
      </div>
    {/if}
  </PanelBoard>
</PanelShell>

<style>
  .global-grid {
    display: flex;
    flex-wrap: wrap;
    padding-top: 8px;
  }

  .global-empty {
    margin: 40px 20px;
    font-family: var(--font-print);
    letter-spacing: 0.06em;
    color: var(--kiwi-print-dim);
    text-transform: uppercase;
    font-size: 12px;
  }

  /* Sections wrap over the screen and share out each line. */
  :global(.panel-shell-touch) .global-grid {
    row-gap: 6px;
  }

  :global(.panel-shell-touch) .global-grid > :global(.panel-section) {
    flex: 1 1 auto;
  }

  :global(.panel-shell-touch) .global-grid :global(.kp-row) {
    flex-wrap: wrap;
    justify-content: space-around;
    gap: 14px 10px;
  }

  :global(.panel-shell-touch) .global-grid :global(.kp-keys) {
    gap: 4px;
  }
</style>
