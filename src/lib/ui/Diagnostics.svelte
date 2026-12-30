<script lang="ts">
  import { onDestroy } from 'svelte';
  import { audioIn } from '../diag/audio.svelte';
  import { voiceTest } from '../diag/runner.svelte';
  import { cents, nearestNote, SILENCE_DB } from '../diag/signal';
  import { advice, CALIBRATION, VOICES } from '../diag/voices';
  import { app } from '../state.svelte';
  import { firmwareJob } from './firmwareJob.svelte';
  import LinkLights from './LinkLights.svelte';
  import Led from './panel/Led.svelte';
  import PanelBoard from './panel/PanelBoard.svelte';
  import PanelButton from './panel/PanelButton.svelte';
  import PanelSection from './panel/PanelSection.svelte';
  import PanelShell from './panel/PanelShell.svelte';
  import SevenSeg from './panel/SevenSeg.svelte';
  import Scope from './Scope.svelte';

  const MANUAL = 'https://prestonbrown.github.io/kiwi106-editor/manual/#firmware';

  let reading = $state({ db: SILENCE_DB, hz: null as number | null, clipped: false });
  let step = $state(CALIBRATION.findIndex((s) => s.id === 'frequency'));

  const device = $derived(app.status === 'connected' ? app.device : null);
  const versions = $derived([
    ['FIRMWARE', device?.programVersion],
    ['BOOT LOADER', device?.bootloaderVersion],
    ['BUILD', device?.build],
    ['DEVICE ID', device && device.deviceId + 1],
  ]);
  const note = $derived(reading.hz === null ? null : nearestNote(reading.hz));
  const cal = $derived(CALIBRATION[step]);
  const off = $derived(cal.hz === null || reading.hz === null ? null : cents(reading.hz, cal.hz));
  /** The manual asks for each voice within this many cents. */
  const TUNED_CENTS = 10;
  const NEEDLE_CENTS = 100;
  // Meter face: pivot at (130, 158), needle swing in radians either side of center
  const SWING = 0.85;
  const ARC_R = 112;
  const LABEL_R = 122;
  function arc(from: number, to: number): string {
    const at = (c: number) => `${130 + ARC_R * Math.sin((c / NEEDLE_CENTS) * SWING)} ${158 - ARC_R * Math.cos((c / NEEDLE_CENTS) * SWING)}`;
    return `M${at(from)} A${ARC_R} ${ARC_R} 0 0 1 ${at(to)}`;
  }
  const tuned = $derived(off !== null && Math.abs(off) <= TUNED_CENTS);

  /** Letters stand in for voice numbers when the test could not pick out voice 1. */
  const label = (i: number) => (result && !result.numbered ? 'ABCDEF'[i] : String(i + 1));
  const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(0);
  const bar = (db: number) => `${Math.max(2, Math.min(100, ((db + 60) / 60) * 100))}%`;
  const result = $derived(voiceTest.last && voiceTest.last.demo === app.demo ? voiceTest.last : null);
  const voices = $derived(Array.from({ length: VOICES }, (_, i) => result?.voices[i]));
  const faults = $derived(result?.voices.flatMap((v, i) => (v.fault ? [{ voice: i, text: advice(v.fault, result.numbered ? i : null) }] : [])) ?? []);

  $effect(() => {
    if (app.demo && app.demoSynth && !audioIn.on) audioIn.startDemo(app.demoSynth);
  });

  void firmwareJob.findSupport().catch((e) => app.fail(e));

  onDestroy(() => {
    voiceTest.stop();
    audioIn.stop();
  });
</script>

<PanelShell designWidth={1500}>
  {#snippet strip()}
    <span class="kp-strip-legend">DIAGNOSTICS</span>
    <span class="kp-strip-spacer"></span>
    {#if audioIn.error}<span class="diag-error">{audioIn.error}</span>{/if}
    {#if app.demo}
      <span class="kp-strip-legend">AUDIO IN: DEMO</span>
    {:else}
      {#if audioIn.devices.length}
        <select class="diag-input" aria-label="Audio input" value={audioIn.deviceId} onchange={(e) => audioIn.start(e.currentTarget.value)}>
          {#each audioIn.devices as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
        </select>
      {/if}
      <button class="kp-strip-key" aria-pressed={audioIn.on} onclick={() => (audioIn.on ? audioIn.stop() : audioIn.start())}>{audioIn.on ? 'STOP' : 'LISTEN'}</button>
    {/if}
  {/snippet}

  <PanelBoard>
    <div class="diag-grid">
      <div class="diag-main">
      <PanelSection title="SCOPE">
        <div class="diag-scope">
          <Scope bind:reading />
          <div class="diag-readouts">
            <div class="diag-readout"><span class="kp-legend">Hz</span><SevenSeg text={reading.hz === null ? ' ---.-' : reading.hz.toFixed(1).padStart(6)} /></div>
            <div class="diag-readout">
              <span class="kp-legend">NOTE</span>
              <span class="kp-lcd diag-lcd">{note ? `${note.name} ${signed(note.cents)}¢` : '--'}</span>
            </div>
            <div class="diag-readout">
              <span class="kp-legend">LEVEL</span>
              <span class="kp-lcd diag-lcd">{reading.db <= -90 ? '--' : `${reading.db.toFixed(1).replace('-', '−')} dB`}</span>
            </div>
            <div class="diag-readout"><span class="kp-legend">CLIP</span><Led on={reading.clipped} /></div>
          </div>
        </div>
      </PanelSection>

      <PanelSection title="SYNTH">
        <div class="diag-synth">
          <dl class="diag-versions">
            {#each versions as [name, value] (name)}<div class="diag-readout"><dt class="kp-legend">{name}</dt><dd class="kp-lcd diag-lcd">{value ?? '--'}</dd></div>{/each}
          </dl>
          <LinkLights words />
          <div class="diag-firmware">
            {#if firmwareJob.support === 'ready'}
              <button class="kp-strip-key" onclick={() => firmwareJob.open().catch((e) => app.fail(e))}>UPDATE FIRMWARE</button>
            {:else if firmwareJob.support === 'unsupported'}
              <span class="diag-firmware-line">The editor cannot update firmware on Windows yet. <a href={MANUAL} target="_blank" rel="noopener noreferrer">See the manual.</a></span>
            {:else if firmwareJob.support}
              <span class="diag-firmware-line">Use the desktop app to update the firmware. <a href={MANUAL} target="_blank" rel="noopener noreferrer">Manual</a></span>
            {/if}
          </div>
          {#if app.error}<p class="diag-error">{app.error}</p>{/if}
        </div>
      </PanelSection>
      </div>

      <div class="diag-side">
        <PanelSection title="VOICE TEST">
          <div class="diag-test">
            <div class="diag-voices">
              <div class="diag-voice diag-voice-legend">
                <span></span><span></span>
                <span>LEVEL</span>
                <span>FILTER</span>
              </div>
              {#each voices as v, i (i)}
                <div class="diag-voice">
                  <span class="diag-voice-number">{label(i)}</span>
                  <Led on={!voiceTest.running && !!v} color={v?.fault ? 'red' : 'green'} />
                  <span class="diag-bar" title={v ? `${v.waveDb.toFixed(1)} dB` : undefined}><i style:height={v ? bar(v.waveDb) : '0'}></i></span>
                  <span class={['diag-cents', { 'is-off': v?.fault === 'filter-off' }]}>{v ? (v.filterCents === null ? 'none' : `${signed(v.filterCents)}¢`) : '--'}</span>
                </div>
              {/each}
              <PanelButton color="orange" width={60} disabled={!app.client || (!voiceTest.running && app.jobRunning)} led={voiceTest.running} onclick={() => (voiceTest.running ? voiceTest.stop() : voiceTest.run())} title="Play each voice and measure it">
                {#snippet top()}{voiceTest.running ? 'STOP' : 'RUN'}{/snippet}
              </PanelButton>
            </div>
            <div class="diag-verdict" role="status">
              {#if !app.client}Connect to the Kiwi-106 first.
              {:else if !audioIn.on}Plug the synth's MONO output into an audio input, then press LISTEN.
              {:else if voiceTest.running}{voiceTest.phase === 'voice 1' ? 'Finding voice 1' : `Playing ${voiceTest.phase} ${voiceTest.count} of ${VOICES}`}. Leave the keys alone.
              {:else if voiceTest.error}{voiceTest.error}
              {:else if result}
                {#if faults.length}
                  <ul>{#each faults as f (f.voice)}<li><b>Voice {label(f.voice)}</b> {f.text}</li>{/each}</ul>
                {:else}All six voices are fine.{/if}
                {#if !result.numbered}<p class="diag-unnumbered">Could not tell which is voice 1. Test mode shows the numbers.</p>{/if}
                <small>{new Date(result.at).toLocaleString()}</small>
              {:else}Takes 10 seconds. Your sound comes back afterward.{/if}
            </div>
          </div>
        </PanelSection>

        <PanelSection title="CALIBRATE">
          <div class="diag-cal">
            <div class="diag-steps">
              {#each CALIBRATION as s, i (s.id)}
                <PanelButton color="blue" width={74} led={step === i} onclick={() => (step = i)}>
                  {#snippet top()}{s.title}{/snippet}
                </PanelButton>
              {/each}
            </div>
            <div class="diag-meter-row">
              {#if cal.hz !== null}
                <div class="diag-meter" role="img" aria-label={off === null ? 'No pitch' : `${off.toFixed(0)} cents from ${cal.hz} Hz`}>
                  <svg viewBox="0 0 260 110">
                    <path d={arc(-NEEDLE_CENTS, NEEDLE_CENTS)} class="diag-arc" />
                    <path d={arc(-TUNED_CENTS, TUNED_CENTS)} class="diag-arc-ok" />
                    {#each [-100, -50, 0, 50, 100] as c (c)}
                      <text x={130 + LABEL_R * Math.sin((c / NEEDLE_CENTS) * SWING)} y={158 - LABEL_R * Math.cos((c / NEEDLE_CENTS) * SWING)}>{c > 0 ? `+${c}` : c}</text>
                    {/each}
                    <path d="M130 158 V50" class="diag-needle" style:transform="rotate({(Math.max(-1.1, Math.min(1.1, (off ?? -NEEDLE_CENTS * 1.1) / NEEDLE_CENTS)) * SWING).toFixed(3)}rad)" />
                  </svg>
                  <span>CENTS</span>
                </div>
                <div class="diag-target">
                  <span class="kp-legend">TARGET</span>
                  <SevenSeg text={cal.hz.toFixed(1).padStart(6)} />
                  <span class="diag-ok"><Led on={tuned} color="green" /> IN TUNE</span>
                </div>
              {:else}
                <div class="diag-probe"><span class="kp-legend">SCOPE PROBE</span>{cal.probe}</div>
              {/if}
              <ol class="diag-how">
                <li>Hold KEY TRANSPOSE while switching on.</li>
                <li>Press BANK {cal.bank}, then play {cal.key}. Each press moves to the next voice.</li>
                <li>Read the voice number on the right digit and turn its trimmer.</li>
              </ol>
            </div>
            <table class="diag-trim">
              <tbody>
                <tr><th>Voice</th>{#each cal.trim as _, i (i)}<td>{i + 1}</td>{/each}</tr>
                <tr><th>Trimmer</th>{#each cal.trim as vr (vr)}<td>VR{vr}</td>{/each}</tr>
              </tbody>
            </table>
            <p class="diag-danger">Lethal voltages inside. Leave it to a technician if you are not sure.</p>
          </div>
        </PanelSection>
      </div>
    </div>
  </PanelBoard>
</PanelShell>

<style>
  .diag-grid {
    display: flex;
    gap: 10px;
    padding-top: 8px;
  }

  .diag-side {
    flex: 1;
    min-width: 0;
  }

  .diag-scope,
  .diag-test,
  .diag-cal {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
  }

  /* Contained: its lines of text never decide how wide the column is. */
  .diag-synth {
    contain: inline-size;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px 32px;
    width: 100%;
    padding: 0 10px;
  }

  .diag-versions {
    display: flex;
    gap: 16px;
    margin: 0;
  }

  .diag-versions dd {
    min-width: 84px;
    margin: 0;
  }

  .diag-firmware {
    flex-basis: 100%;
  }

  .diag-firmware-line {
    font-size: 12.5px;
  }

  .diag-firmware-line a {
    color: var(--color-accent);
    user-select: all;
  }

  .diag-synth .diag-error {
    flex-basis: 100%;
    margin: 0;
  }

  .diag-scope {
    align-self: flex-start;
  }

  .diag-readouts {
    display: flex;
    align-items: flex-end;
    gap: 22px;
    padding: 0 10px;
  }

  .diag-readout {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .diag-lcd {
    min-width: 118px;
    padding: 9px 12px;
    font-size: 19px;
    text-align: center;
    text-transform: none;
    white-space: nowrap;
  }

  .diag-input {
    max-width: 320px;
  }

  .diag-error {
    color: var(--kiwi-ink-page2);
    font-size: 12px;
  }

  .diag-voices {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }

  .diag-voice {
    display: grid;
    grid-template-rows: 20px 14px 84px 22px;
    justify-items: center;
    align-items: center;
    gap: 6px;
    width: 72px;
    padding: 6px 0;
    border-radius: var(--radius);
    font-family: var(--font-print);
  }

  .diag-unnumbered {
    margin: 0;
    color: var(--kiwi-ink-page2);
  }

  .diag-voice-legend {
    width: 48px;
    font-size: 9.5px;
    letter-spacing: 0.04em;
  }

  .diag-voice-number {
    font-size: 17px;
    font-weight: 700;
  }

  .diag-bar {
    position: relative;
    width: 18px;
    height: 84px;
    border-radius: 2px;
    background: var(--kiwi-slot);
    box-shadow:
      inset 0 2px 4px #000,
      0 1px 0 rgb(255 255 255 / 0.15);
  }

  .diag-bar i {
    position: absolute;
    inset: auto 3px 2px;
    max-height: calc(100% - 4px);
    background: repeating-linear-gradient(0deg, var(--kiwi-led-green) 0 4px, transparent 4px 6px);
  }

  .diag-cents {
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .diag-cents.is-off {
    color: var(--kiwi-ink-orange);
    font-weight: 700;
  }

  .diag-verdict {
    min-height: 104px;
    padding: 10px 14px;
    border-radius: var(--radius);
    background: rgb(0 0 0 / 0.28);
    font-size: 13px;
    line-height: 1.5;
  }

  .diag-verdict ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .diag-verdict b {
    color: var(--kiwi-ink-orange);
    margin-right: 6px;
  }

  .diag-verdict small {
    color: var(--kiwi-print-dim);
  }

  .diag-steps {
    display: flex;
    gap: 14px;
  }

  .diag-meter-row {
    display: flex;
    align-items: center;
    gap: 20px;
    min-height: 128px;
  }

  /* A lit panel meter */
  .diag-meter {
    position: relative;
    flex: none;
    width: 230px;
    border-radius: 5px;
    overflow: hidden;
    background: linear-gradient(180deg, #f7edcb, #e6d59c);
    box-shadow:
      inset 0 2px 6px rgb(0 0 0 / 0.5),
      0 0 0 3px #0c0c0d,
      0 1px 0 3px rgb(255 255 255 / 0.15);
    color: #2a2418;
  }

  .diag-meter svg {
    display: block;
  }

  .diag-meter span {
    position: absolute;
    right: 10px;
    bottom: 5px;
    font-size: 9px;
    font-weight: 700;
  }

  .diag-meter text {
    font-size: 11px;
    font-weight: 700;
    text-anchor: middle;
    fill: currentColor;
  }

  .diag-arc,
  .diag-arc-ok,
  .diag-needle {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
  }

  .diag-arc-ok {
    stroke: var(--kiwi-tag-green);
    stroke-width: 7;
  }

  .diag-needle {
    stroke: var(--kiwi-red);
    stroke-width: 2;
    transform-origin: 130px 158px;
    transition: transform 120ms ease-out;
  }

  .diag-target {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .diag-ok {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    font-weight: 700;
  }

  .diag-probe {
    width: 230px;
    font-size: 15px;
    line-height: 1.4;
  }

  .diag-probe .kp-legend {
    display: block;
    margin-bottom: 6px;
    text-align: left;
  }

  .diag-how {
    flex: 1;
    margin: 0;
    padding-left: 18px;
    font-size: 12.5px;
    line-height: 1.45;
  }

  .diag-trim {
    border-collapse: collapse;
    font-size: 13px;
  }

  .diag-trim th {
    width: 80px;
    text-align: left;
    font-weight: 400;
    color: var(--kiwi-print-dim);
  }

  .diag-trim td {
    padding: 4px 0;
    text-align: center;
    font-weight: 700;
  }

  .diag-trim tr + tr {
    border-top: 1px solid rgb(255 255 255 / 0.2);
  }

  .diag-danger {
    margin: 0;
    font-size: 12px;
    color: var(--kiwi-ink-page2);
  }
</style>
