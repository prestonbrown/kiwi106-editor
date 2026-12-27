<script lang="ts">
  import { app } from '../state.svelte';
  import { clockByteToBpm } from '../protocol/global';
  import { CLOCK_DIVIDE } from '../protocol/patch';
  import Fader from './panel/Fader.svelte';
  import PanelBoard from './panel/PanelBoard.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import PanelSection from './panel/PanelSection.svelte';
  import PanelShell from './panel/PanelShell.svelte';
  import PanelSwitch from './panel/PanelSwitch.svelte';
  import Stepper from './panel/Stepper.svelte';
  import SynthPanel from './panel/SynthPanel.svelte';
  import SlotNames from './SlotNames.svelte';
  import { layout } from './layout.svelte';
  import ModernPanel from './modern/ModernPanel.svelte';
  import { def, max, set, val } from './patchValues.svelte';

  // The Patch page: the synth's own panel, then the settings it has no control for.
  interface Props {
    onpage: (page: 'sysex' | 'global') => void;
  }
  let { onpage }: Props = $props();

  // Without the bender block on screen, its settings move in with the extras.
  const compact = $derived(layout.view !== 'full');
  const tall = $derived(compact ? 88 : 118);

  const ARP_MODES = ['UP', 'DOWN', 'U/D', 'RND', 'PLAYED'];
  const PWM_SOURCES = ['MAN', 'LFO1', 'LFO2', 'ENV1', 'ENV2'];
  const SYNC = def('lfo1Sync').options!;
  const DYN = ['OFF', '30%', '60%', '100%'];
</script>

{#if layout.view === 'modern'}
<ModernPanel />
{:else}
<div class={['kp-page', { 'is-compact': compact, 'is-aged': layout.aged, 'is-jupiter': layout.jupiter }]}>
<SynthPanel view={layout.view} {onpage} />

{#if layout.view !== 'essential'}
  <div class="kp-extras">
    <PanelShell designWidth={compact ? 920 : 1880}>
      <PanelBoard variant="sub">
  <div class="kp-ext">
    <PanelSection title="DCO MOD">
        <Fader height={tall} label="ENV" value={val('dcoEnvAmount')} max={4095} onchange={set('dcoEnvAmount')} />
        <PanelSwitch up={val('dcoEnvSelect') === 0} onchange={(up) => set('dcoEnvSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}ENV1{/snippet}
          {#snippet downLabel()}ENV2{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('dcoEnvPolarity') === 0} onchange={(up) => set('dcoEnvPolarity')(up ? 0 : 1)}>
          {#snippet upLabel()}NORM{/snippet}
          {#snippet downLabel()}INV{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('dcoLfoSelect') === 0} onchange={(up) => set('dcoLfoSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}LFO1{/snippet}
          {#snippet downLabel()}LFO2{/snippet}
        </PanelSwitch>
        {#if compact}
            <Fader height={tall} label="BEND" value={val('dcoBendAmount')} max={4095} onchange={set('dcoBendAmount')} />
            <Fader height={tall} label="BEND<br>LFO" value={val('dcoBendLfoAmount')} max={4095} onchange={set('dcoBendLfoAmount')} />
          {/if}
          <div class="kp-group">
          <span class="kp-legend">PWM SOURCE</span>
          <div class="kp-keys kp-keys-tight">
            {#each PWM_SOURCES as s, i (s)}
              <PanelButton color="blue" led={val('pwmSource') === i} onclick={() => set('pwmSource')(i)} width={32}>
                {#snippet top()}{s}{/snippet}
              </PanelButton>
            {/each}
          </div>
        </div>
        <PanelSwitch up={val('pwmEnvPolarity') === 0} onchange={(up) => set('pwmEnvPolarity')(up ? 0 : 1)}>
          {#snippet upLabel()}PWM<br />NORM{/snippet}
          {#snippet downLabel()}INV{/snippet}
        </PanelSwitch>
      </PanelSection>

    <PanelSection title="VCF MOD">
        <PanelSwitch up={val('vcfEnvSelect') === 0} onchange={(up) => set('vcfEnvSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}ENV1{/snippet}
          {#snippet downLabel()}ENV2{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('vcfLfoSelect') === 0} onchange={(up) => set('vcfLfoSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}LFO1{/snippet}
          {#snippet downLabel()}LFO2{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('vcfLfoPolarity') === 0} onchange={(up) => set('vcfLfoPolarity')(up ? 0 : 1)}>
          {#snippet upLabel()}LFO<br />NORM{/snippet}
          {#snippet downLabel()}INV{/snippet}
        </PanelSwitch>
          {#if compact}<Fader height={tall} label="BEND" value={val('vcfBendAmount')} max={4095} onchange={set('vcfBendAmount')} />{/if}
        </PanelSection>

    <PanelSection title="VCA MOD">
        <Fader height={tall} label="LFO" value={val('vcaLfoAmount')} max={4095} onchange={set('vcaLfoAmount')} />
        <PanelSwitch up={val('vcaEnvSelect') === 0} onchange={(up) => set('vcaEnvSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}ENV1{/snippet}
          {#snippet downLabel()}ENV2{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('vcaLfoSelect') === 0} onchange={(up) => set('vcaLfoSelect')(up ? 0 : 1)}>
          {#snippet upLabel()}LFO1{/snippet}
          {#snippet downLabel()}LFO2{/snippet}
        </PanelSwitch>
        <PanelSwitch up={val('vcaLfoPolarity') === 0} onchange={(up) => set('vcaLfoPolarity')(up ? 0 : 1)}>
          {#snippet upLabel()}LFO<br />NORM{/snippet}
          {#snippet downLabel()}INV{/snippet}
        </PanelSwitch>
      </PanelSection>

    {#each [1, 2] as const as n (n)}
      <PanelSection title="LFO {n}">
        {#if n === 2}
          <Fader height={tall} label="RATE" name="LFO 2 rate" value={val('lfo2Rate')} max={4095} onchange={set('lfo2Rate')} />
          <Fader height={tall} label="DELAY" name="LFO 2 delay" value={val('lfo2Delay')} max={4095} onchange={set('lfo2Delay')} />
        {/if}
        <PanelSwitch title={n === 2 ? 'Plus stops LFO 2 unless it is synced (firmware 2.04)' : undefined} up={val(`lfo${n}Mode`) === 0} onchange={(up) => set(`lfo${n}Mode`)(up ? 0 : 1)}>
          {#snippet upLabel()}NORM{/snippet}
          {#snippet downLabel()}PLUS{/snippet}
        </PanelSwitch>
        <Stepper
          label="Sync"
          value={val(`lfo${n}Sync`)}
          max={max(`lfo${n}Sync`)}
          onchange={set(`lfo${n}Sync`)}
          display={(v) => (v === 0 ? '--' : String(v))}
          legend={(v) => SYNC[v]}
        />
      </PanelSection>
    {/each}

    <PanelSection title="ENV 2">
      {#each ['Attack', 'Decay', 'Sustain', 'Release'] as const as s (s)}
        <Fader height={tall} label={s[0]} name="ENV 2 {s.toLowerCase()}" value={val(`env2${s}`)} max={4095} onchange={set(`env2${s}`)} />
      {/each}
    </PanelSection>

    <PanelSection title="VOICE">
        <Fader height={tall} label="DETUNE" value={val('detune')} max={4095} onchange={set('detune')} />
        <PanelSwitch up={val('detuneScope') === 0} onchange={(up) => set('detuneScope')(up ? 0 : 1)}>
          {#snippet upLabel()}UNI{/snippet}
          {#snippet downLabel()}ALL{/snippet}
        </PanelSwitch>
          {#if compact}
            <Fader height={tall} label="PORTA" value={val('portamentoRate')} max={4095} onchange={set('portamentoRate')} />
            <PanelButton color="orange" led={app.portamentoOn} onclick={() => app.setPortamento(!app.portamentoOn)} width={36}>
              {#snippet top()}PORTA<br />ON{/snippet}
            </PanelButton>
          {/if}
        </PanelSection>

    <PanelSection title="SEQUENCE / PATTERN">
        <Stepper label="Tempo" value={val('patchTempo')} max={255} onchange={set('patchTempo')} digits={3} display={(v) => (v === 0 ? '---' : clockByteToBpm(v).toFixed(0))} legend={(v) => (v === 0 ? 'GLOBAL' : 'BPM')} />
        <Stepper label="Seq rate" value={val('seqClockDivide')} max={max('seqClockDivide')} onchange={set('seqClockDivide')} display={(v) => String(v + 1)} legend={(v) => CLOCK_DIVIDE[v]} />
        <SlotNames />
        <Stepper label="Transpose" value={val('seqTranspose')} max={36} onchange={set('seqTranspose')} digits={3} display={(v) => String(v - 12)} legend={() => (val('seqAutoTranspose') ? 'SEMITONES' : 'NEEDS AUTO')} />
        <div class="kp-keys kp-keys-tight">
          <PanelButton color="blue" led={val('seqKeyDownPlay') === 1} onclick={() => set('seqKeyDownPlay')(1 - val('seqKeyDownPlay'))} width={40}>
            {#snippet top()}KEY<br />DOWN{/snippet}
          </PanelButton>
          <PanelButton color="blue" led={val('seqAutoTranspose') === 1} onclick={() => set('seqAutoTranspose')(1 - val('seqAutoTranspose'))} width={40}>
            {#snippet top()}AUTO<br />TRANS{/snippet}
          </PanelButton>
          <PanelButton color="blue" led={val('seqTransposeReset') === 1} onclick={() => set('seqTransposeReset')(1 - val('seqTransposeReset'))} width={40}>
            {#snippet top()}TRANS<br />RESET{/snippet}
          </PanelButton>
        </div>
    </PanelSection>

    <PanelSection title="ARPEGGIO">
        <div class="kp-group">
          <span class="kp-legend">RANGE</span>
          <div class="kp-keys kp-keys-tight">
            {#each ['1', '2', '3'] as o, i (o)}
              <PanelButton color="orange" led={val('arpOctaves') === i} onclick={() => set('arpOctaves')(i)} width={28}>
                {#snippet top()}{o}{/snippet}
              </PanelButton>
            {/each}
          </div>
        </div>
        <div class="kp-group">
          <span class="kp-legend">MODE</span>
          <div class="kp-keys kp-keys-tight">
            {#each ARP_MODES as m, i (m)}
              <PanelButton color="orange" led={val('arpMode') === i} onclick={() => set('arpMode')(i)} width={34}>
                {#snippet top()}{m}{/snippet}
              </PanelButton>
            {/each}
          </div>
        </div>
        <Stepper label="Rate" value={val('arpClockDivide')} max={max('arpClockDivide')} onchange={set('arpClockDivide')} display={(v) => String(v + 1)} legend={(v) => CLOCK_DIVIDE[v]} />
      </PanelSection>

    <PanelSection title="PERFORMANCE">
        {#each [['at', 'AFTERTOUCH'], ['mw', 'MOD WHEEL']] as [p, title] (p)}
          <div class="kp-group">
            <span class="kp-legend">{title}</span>
            <div class="kp-keys kp-keys-tight">
              {#each [['DcoLfo', 'DCO'], ['Vcf', 'VCF'], ['Vca', 'VCA']] as [k, l] (k)}
                <PanelButton color="blue" led={val(`${p}${k}`) === 1} onclick={() => set(`${p}${k}`)(1 - val(`${p}${k}`))} width={32}>
                  {#snippet top()}{l}{/snippet}
                </PanelButton>
              {/each}
            </div>
          </div>
        {/each}
        <Stepper label="Vel → VCF" value={val('dynamicsVcf')} max={3} onchange={set('dynamicsVcf')} display={(v) => String(v)} legend={(v) => DYN[v]} digits={1} />
        <Stepper label="Vel → VCA" value={val('dynamicsVca')} max={3} onchange={set('dynamicsVca')} display={(v) => String(v)} legend={(v) => DYN[v]} digits={1} />
      </PanelSection>
  </div>
      </PanelBoard>
    </PanelShell>
  </div>
{/if}
</div>
{/if}

<style>
  .kp-page {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  /* Folded panel with the extras beside it, or below it when the window is narrow */
  .kp-page.is-compact {
    flex-flow: row wrap;
    justify-content: center;
    align-items: flex-start;
  }

  .kp-page.is-compact .kp-extras {
    flex: 1 1 680px;
    min-width: 0;
    max-width: 1060px;
  }

  .kp-ext {
    display: flex;
    flex-wrap: wrap;
  }
</style>
