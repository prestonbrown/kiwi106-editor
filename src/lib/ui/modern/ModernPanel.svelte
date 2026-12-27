<script lang="ts">
  import type { Snippet } from 'svelte';
  import { type SlotKind, SLOT_PARAM } from '../../midi/slotNames';
  import { clockByteToBpm } from '../../protocol/global';
  import { SLOT_COUNT } from '../../protocol/sequence';
  import { app } from '../../state.svelte';
  import { layout } from '../layout.svelte';
  import { ENV_UP, GATE, PULSE, SAW, WAVES } from '../panel/icons';
  import { def, val } from '../patchValues.svelte';
  import { readNames } from '../readNames.svelte';
  import SlotChoice from '../SlotChoice.svelte';
  import EnvGraph from './EnvGraph.svelte';
  import FilterGraph from './FilterGraph.svelte';
  import FlatFader from './FlatFader.svelte';
  import FlatPick from './FlatPick.svelte';
  import FlatSelect from './FlatSelect.svelte';
  import FlatToggle from './FlatToggle.svelte';
  import FlatValue from './FlatValue.svelte';
  import ModernBar from './ModernBar.svelte';
  import ModernKeys from './ModernKeys.svelte';
  import LfoTrace from './motion/LfoTrace.svelte';
  import { routes } from './routes';
  import { SEMITONES } from './shown';
  import { session } from './session.svelte';
  import TouchDock from './TouchDock.svelte';

  // Every patch setting on one flat page, in three rows: where the sound starts and ends, the filters and envelopes, and what plays it.

  $effect.pre(() => {
    void app.rev;
    session.follow();
  });

  const words = (texts: string[], color?: 'cream' | 'orange' | 'blue' | 'green') => texts.map((text, v) => ({ v, text, color: color ?? ('cream' as const) }));
  const LFOS = words(['LFO1', 'LFO2'], 'blue');
  const ENVS = words(['ENV1', 'ENV2'], 'green');
  const SIGNS = words(['Norm', 'Inv']);
  const VOICES = [
    { name: 'Poly', keys: [[0, '1'], [1, '2']] },
    { name: 'Unison', keys: [[2, 'Leg'], [3, 'Stac']] },
    { name: 'Mono', keys: [[4, 'Leg'], [5, 'Stac']] },
  ];
  const DYNAMICS = words(['Off', '30', '60', '100'], 'blue');
  const CONTROLS = [
    { name: 'Aftertouch', id: 'at' },
    { name: 'Mod wheel', id: 'mw' },
  ];
  const LFO2_STOPPED = $derived(val('lfo2Mode') === 1 && val('lfo2Sync') === 0);
</script>

{#snippet section(title: string, cls: string, body: Snippet, extra?: Snippet)}
  <section class={['mv-section', cls]} aria-label={title}>
    <h2 class="mv-head">{title}{@render extra?.()}</h2>
    <div class="mv-body">{@render body()}</div>
  </section>
{/snippet}

{#snippet copy(kind: 'lfo' | 'env', n: 1 | 2)}
  <button class="mv-copy" title="Copy {kind.toUpperCase()}-{n} to {kind.toUpperCase()}-{3 - n}" onclick={() => session.copySection(kind, n)}>Copy to {3 - n}</button>
{/snippet}

{#snippet driven(kind: 'lfo' | 'env', n: 1 | 2)}
  {const to = $derived(routes(val, kind, n))}
  <span class="mv-routes" title="What it drives now">{to.length ? `→ ${to.join(' ')}` : ''}</span>
{/snippet}

{#snippet lfoNote(n: 1 | 2)}
  {#if n === 2 && LFO2_STOPPED}<span class="mv-warn" title="Plus stops LFO 2 unless it is synced (firmware 2.04)">Needs sync</span>{:else}{@render driven('lfo', n)}{/if}
{/snippet}

{#snippet lfo(n: 1 | 2)}
  {#snippet head()}<span class="mv-head-note mv-only-coarse">{@render lfoNote(n)}</span><span class="mv-head-copy mv-only-fine">{@render copy('lfo', n)}</span>{/snippet}
  {#snippet body()}
    <div class="mv-top">
      <FlatPick id="lfo{n}Wave" name="LFO {n} wave" columns={3} options={WAVES.map((icon, v) => ({ v, icon, color: 'blue' }))} />
    </div>
    <div class="mv-faders">
      <FlatFader id="lfo{n}Rate" label="Rate" />
      <FlatFader id="lfo{n}Delay" label="Delay" />
    </div>
    <div class="mv-foot">
      <div class="mv-line mv-lfo-mode">
        <FlatToggle id="lfo{n}Mode" name="LFO {n} Plus mode" text="Plus" />
        <span class="mv-only-coarse">{@render copy('lfo', n)}</span>
        <FlatSelect id="lfo{n}Sync" name="LFO {n} sync" />
      </div>
      <div class="mv-only-fine mv-lfo-note">{@render lfoNote(n)}<LfoTrace {n} /></div>
    </div>
  {/snippet}
  {@render section(`LFO-${n}`, 'mv-lfo', body, head)}
{/snippet}

{#snippet env(n: 1 | 2)}
  {#snippet head()}<span class="mv-head-note">{@render driven('env', n)}</span><span class="mv-head-copy mv-only-fine">{@render copy('env', n)}</span>{/snippet}
  {#snippet body()}
    <EnvGraph {n} />
    <div class="mv-faders">
      {#each ['Attack', 'Decay', 'Sustain', 'Release'] as s (s)}<FlatFader id="env{n}{s}" label={s} tone="env" />{/each}
    </div>
    <div class="mv-env-foot mv-only-coarse">{@render copy('env', n)}</div>
  {/snippet}
  {@render section(`ENV-${n}`, 'mv-env', body, head)}
{/snippet}

{#snippet dco()}
  <div class="mv-top">
    <div class="mv-waves">
      <FlatPick id="dcoRange" name="DCO range" options={words(["16'", "8'", "4'"])} />
      <FlatToggle id="dcoPulse" name="Pulse wave" icon={PULSE} />
      <FlatToggle id="dcoSaw" name="Saw wave" icon={SAW} />
    </div>
    <div class="mv-line">
      <span class="mv-label">PWM</span>
      <FlatPick id="pwmSource" name="PWM source" options={[{ v: 0, text: 'Manual' }, { v: 1, text: 'LFO1', color: 'blue' }, { v: 2, text: 'LFO2', color: 'blue' }, { v: 3, text: 'ENV1', color: 'green' }, { v: 4, text: 'ENV2', color: 'green' }]} />
    </div>
  </div>
  <div class="mv-faders">
    <div class="mv-column"><FlatFader id="dcoLfoAmount" label="LFO" tone="lfo" /><FlatPick small id="dcoLfoSelect" name="DCO LFO source" options={LFOS} /></div>
    <div class="mv-column">
      <FlatFader id="dcoEnvAmount" label="ENV" tone="env" />
      <FlatPick small id="dcoEnvSelect" name="DCO ENV source" options={ENVS} />
      <FlatPick small id="dcoEnvPolarity" name="DCO ENV polarity" options={SIGNS} />
    </div>
    <div class="mv-column">
      <FlatFader id="pwmAmount" label="PWM" />
      <FlatPick small id="pwmEnvPolarity" name="PWM ENV polarity" idle={val('pwmSource') < 3} options={SIGNS} />
    </div>
    <FlatFader id="subLevel" label="Sub" />
    <FlatFader id="noiseLevel" label="Noise" />
    <FlatFader id="dcoBendAmount" label="Bend" />
    <FlatFader id="dcoBendLfoAmount" label="Bend LFO" tone="lfo" />
  </div>
{/snippet}

{#snippet hpf()}
  <div class="mv-faders"><FlatFader id="hpf" label="Freq" /></div>
{/snippet}

{#snippet vcf()}
  <FilterGraph />
  <div class="mv-faders">
    <FlatFader id="vcfCutoff" label="Freq" />
    <FlatFader id="vcfResonance" label="Res" />
    <div class="mv-column">
      <FlatFader id="vcfEnvAmount" label="ENV" tone="env" />
      <FlatPick small id="vcfEnvSelect" name="VCF ENV source" options={ENVS} />
      <FlatPick small id="vcfEnvPolarity" name="VCF ENV polarity" options={SIGNS} />
    </div>
    <div class="mv-column">
      <FlatFader id="vcfLfoAmount" label="LFO" tone="lfo" />
      <FlatPick small id="vcfLfoSelect" name="VCF LFO source" options={LFOS} />
      <FlatPick small id="vcfLfoPolarity" name="VCF LFO polarity" options={SIGNS} />
    </div>
    <FlatFader id="vcfKeyAmount" label="Kybd" />
    <FlatFader id="vcfBendAmount" label="Bend" />
  </div>
{/snippet}

{#snippet vca()}
  <div class="mv-top">
    <FlatPick id="vcaGate" name="VCA mode" options={[{ v: 0, icon: ENV_UP }, { v: 1, icon: GATE }]} />
    <FlatPick id="vcaEnvSelect" name="VCA envelope" idle={val('vcaGate') === 1} options={ENVS} />
  </div>
  <div class="mv-faders">
    <FlatFader id="vcaLevel" label="Level" />
    <div class="mv-column">
      <FlatFader id="vcaLfoAmount" label="LFO" tone="lfo" />
      <FlatPick small id="vcaLfoSelect" name="VCA LFO source" options={LFOS} />
      <FlatPick small id="vcaLfoPolarity" name="VCA LFO polarity" options={SIGNS} />
    </div>
  </div>
{/snippet}

{#snippet chorus()}
  <FlatPick id="chorus" name="Chorus" columns={1} options={[{ v: 0, text: 'Off' }, { v: 1, text: 'I', color: 'orange' }, { v: 2, text: 'II', color: 'orange' }]} />
{/snippet}

{#snippet voice()}
  <div class="mv-voice-modes">
    <div class="mv-voice-grid" role="radiogroup" aria-label="Voice mode" data-param="voiceMode">
      {#each VOICES as g (g.name)}
        <span class="mv-label">{g.name}</span>
        {#each g.keys as [v, text] (v)}
          <label class={['mv-key mv-key-cream', { 'is-on': val('voiceMode') === v }]} title={def('voiceMode').options![+v]}>
            <input class="mv-key-radio" type="radio" name="mv-voiceMode" checked={val('voiceMode') === v} aria-label={def('voiceMode').options![+v]} onchange={() => session.edit('voiceMode', +v)} />{text}
          </label>
        {/each}
      {/each}
    </div>
    <div class="mv-line"><span class="mv-label">Detune</span><FlatPick id="detuneScope" name="Detune applies to" options={words(['Unison', 'All'])} /></div>
  </div>
  <div class="mv-faders">
    <FlatFader id="detune" label="Detune" />
    <FlatFader id="portamentoRate" label="Porta" zero="Off" />
  </div>
{/snippet}

{#snippet field(label: string, body: Snippet)}
  <div class="mv-field"><span class="mv-label">{label}</span><div class="mv-field-row">{@render body()}</div></div>
{/snippet}

{#snippet arp()}
  {#snippet run()}<FlatToggle id="arpEnable" name="Arpeggiator" text="On" /><FlatToggle id="hold" name="Hold" text="Hold" />{/snippet}
  {#snippet range()}<FlatPick id="arpOctaves" name="Arpeggiator range" options={words(['1', '2', '3'], 'orange')} />{/snippet}
  {#snippet rate()}<FlatSelect id="arpClockDivide" name="Arpeggiator rate" />{/snippet}
  {#snippet mode()}<FlatPick id="arpMode" name="Arpeggiator mode" options={words(['Up', 'Down', 'U/D', 'Random', 'Played'], 'orange')} />{/snippet}
  {@render field('Run', run)}{@render field('Octaves', range)}{@render field('Rate', rate)}{@render field('Mode', mode)}
{/snippet}

{#snippet slot(kind: SlotKind)}
  <div class="mv-readout-room"><SlotChoice {kind} changed={session.changed(SLOT_PARAM[kind])} onchange={(v) => session.edit(SLOT_PARAM[kind], v)} /></div>
{/snippet}

{#snippet seq()}
  {#snippet run()}<FlatToggle id="seqEnable" name="Sequencer" text="On" />{/snippet}
  {#snippet load()}{@render slot('sequence')}{/snippet}
  {#snippet rate()}<FlatSelect id="seqClockDivide" name="Sequencer rate" />{/snippet}
  {#snippet transpose()}<div class="mv-solo" data-param="seqTranspose"><FlatValue id="seqTranspose" name="Sequence transpose, semitones" shown={SEMITONES} /></div>{/snippet}
  {#snippet keys()}
    <FlatToggle id="seqAutoTranspose" name={def('seqAutoTranspose').label} text="Follow key" />
    <FlatToggle id="seqKeyDownPlay" name={def('seqKeyDownPlay').label} text="Key down" />
    <FlatToggle id="seqTransposeReset" name={def('seqTransposeReset').label} text="Restart" />
  {/snippet}
  {@render field('Run', run)}{@render field('Sequence', load)}{@render field('Rate', rate)}{@render field('Keys', keys)}{@render field(val('seqAutoTranspose') ? 'Semitones' : 'Needs Follow key', transpose)}
{/snippet}

{#snippet pattern()}
  {#snippet run()}<FlatToggle id="patternEnable" name="Pattern" text="On" />{/snippet}
  {#snippet load()}{@render slot('pattern')}{/snippet}
  {#snippet tempo()}<div class="mv-solo" data-param="patchTempo"><FlatValue id="patchTempo" name="Patch tempo, BPM" shown={clockByteToBpm} zero="Global" /></div>{/snippet}
  {#snippet names()}
    <button class="mv-btn mv-names" disabled={readNames.disabled} aria-label={readNames.reading ? 'Cancel reading names' : 'Read names'} title={readNames.why ?? 'Read all pattern and sequence names from the synth'} onclick={() => readNames.press()}>{readNames.reading ? 'Cancel' : 'Read'}</button>
  {/snippet}
  {@render field('Run', run)}{@render field('Tempo BPM', tempo)}{@render field(readNames.reading ? `${app.namesProgress} of ${SLOT_COUNT}` : 'Names', names)}{@render field('Pattern', load)}
{/snippet}

{#snippet performance()}
  <div class="mv-matrix">
    <span></span>{#each ['DCO LFO', 'VCF', 'VCA'] as t (t)}<span class="mv-label mv-matrix-head">{t}</span>{/each}
    <span class="mv-label">Velocity</span><span></span>
    <FlatPick small id="dynamicsVcf" name="Velocity to VCF" options={DYNAMICS} />
    <FlatPick small id="dynamicsVca" name="Velocity to VCA" options={DYNAMICS} />
    {#each CONTROLS as c (c.id)}
      <span class="mv-label">{c.name}</span>
      {#each ['DcoLfo', 'Vcf', 'Vca'] as t (t)}<FlatToggle id="{c.id}{t}" name={def(`${c.id}${t}`).label} />{/each}
    {/each}
  </div>
{/snippet}

<div class={['mv', { 'is-jupiter': layout.jupiter, 'is-playing': layout.keys }]}>
  <ModernBar />
  <div class="mv-plate">
    <div class="mv-row">
      {@render lfo(1)}
      {@render lfo(2)}
      {@render section('DCO', 'mv-dco', dco)}
      {@render section('VCA', 'mv-vca', vca)}
      {@render section('CHORUS', 'mv-chorus', chorus)}
      {@render section('VOICE', 'mv-voice', voice)}
    </div>
    <div class="mv-row mv-row-main">
      <div class="mv-together mv-filters">
        {@render section('HPF', 'mv-hpf', hpf)}
        {@render section('VCF', 'mv-vcf', vcf)}
      </div>
      <div class="mv-together mv-envs">
        {@render env(1)}
        {@render env(2)}
      </div>
    </div>
    <div class="mv-row mv-row-play">
      {@render section('ARPEGGIO', 'mv-flow mv-arp', arp)}
      {@render section('SEQUENCE', 'mv-flow mv-seq', seq)}
      {@render section('PATTERN', 'mv-flow mv-patt', pattern)}
      {@render section('PERFORMANCE', 'mv-perf', performance)}
    </div>
  </div>
  <div class="mv-bottom">
    <TouchDock />
    {#if layout.keys}<ModernKeys />{/if}
  </div>
</div>
