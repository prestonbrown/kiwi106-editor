<script lang="ts">
  import { audioIn } from '../diag/audio.svelte';
  import { levelDb, peak, pitchHz, triggerIndex } from '../diag/signal';
  import OptionKeys from './panel/OptionKeys.svelte';
  import PanelButton from './panel/PanelButton.svelte';

  // A storage-scope face for the audio input: triggered trace, 10 x 8 divisions, self-ranging height.
  interface Reading {
    db: number;
    hz: number | null;
    clipped: boolean;
  }
  let { reading = $bindable() }: { reading: Reading } = $props();

  const W = 640;
  const H = 400;
  const DIVS_X = 10;
  const DIVS_Y = 8;
  const MS_PER_DIV = [0.5, 1, 2, 5, 10];
  /** Full scale per division, smallest first. */
  const GAINS = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25];
  const READ_EVERY_MS = 120;
  const PITCH_SAMPLES = 8192;

  let canvas: HTMLCanvasElement;
  let timebase = $state(2);
  let frozen = $state(false);
  let gain = $state(GAINS.length - 1);

  $effect(() => {
    const g = canvas.getContext('2d')!;
    const css = getComputedStyle(canvas);
    const grid = css.getPropertyValue('--scope-grid');
    const trace = css.getPropertyValue('--scope-trace');
    const ratio = Math.min(3, window.devicePixelRatio * 1.5);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    g.scale(ratio, ratio);
    let lastRead = 0;
    let raf = 0;

    const drawGrid = () => {
      g.clearRect(0, 0, W, H);
      g.strokeStyle = grid;
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 1; i < DIVS_X; i++) g.rect((i * W) / DIVS_X, 0, 0, H);
      for (let i = 1; i < DIVS_Y; i++) g.rect(0, (i * H) / DIVS_Y, W, 0);
      for (let i = 1; i < DIVS_X * 5; i++) g.rect((i * W) / (DIVS_X * 5), H / 2 - 4, 0, 8);
      for (let i = 1; i < DIVS_Y * 5; i++) g.rect(W / 2 - 4, (i * H) / (DIVS_Y * 5), 8, 0);
      g.stroke();
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (frozen) return;
      drawGrid();
      if (!audioIn.on) return;
      const span = Math.round((MS_PER_DIV[timebase] * DIVS_X * audioIn.sampleRate) / 1000);
      // Extra samples give the trigger one 25 ms cycle to search.
      const slack = Math.round(audioIn.sampleRate * 0.025);
      const x = audioIn.latest(span + slack);
      const from = triggerIndex(x, slack);
      // Step up at once, and down only when the trace would be well under half height.
      const p = peak(x);
      const fits = GAINS.findIndex((v) => v * (DIVS_Y / 2) > p * 1.05);
      const want = fits < 0 ? GAINS.length - 1 : fits;
      if (want > gain || want < gain - 1) gain = want;

      if (now - lastRead > READ_EVERY_MS) {
        lastRead = now;
        const long = audioIn.latest(PITCH_SAMPLES);
        const db = levelDb(long);
        reading = { db, hz: db > -50 ? pitchHz(long, audioIn.sampleRate) : null, clipped: peak(long) > 0.99 };
      }

      const scale = H / DIVS_Y / GAINS[gain];
      g.beginPath();
      for (let i = 0; i <= span; i++) g.lineTo((i / span) * W, H / 2 - (x[from + i] ?? 0) * scale);
      g.strokeStyle = trace;
      g.lineJoin = 'round';
      g.shadowColor = trace;
      g.shadowBlur = 9 * ratio;
      g.lineWidth = 1.8;
      g.stroke();
      g.shadowBlur = 0;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="scope">
  <div class="scope-bezel">
    <canvas bind:this={canvas} class="scope-tube" aria-label="Oscilloscope trace of the audio input"></canvas>
    <span class="scope-corner">{MS_PER_DIV[timebase]} ms/div</span>
    <span class="scope-corner scope-corner-right">{(GAINS[gain] * 100).toFixed(1)}% FS/div</span>
    {#if !audioIn.on}<span class="scope-off">Press LISTEN</span>{/if}
  </div>
  <div class="scope-keys">
    <OptionKeys label="TIME / DIV (ms)" options={MS_PER_DIV.map(String)} value={timebase} onchange={(v) => (timebase = v)} width={38} />
    <PanelButton color="orange" led={frozen} width={44} onclick={() => (frozen = !frozen)}>
      {#snippet top()}FREEZE{/snippet}
    </PanelButton>
  </div>
</div>

<style>
  .scope {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .scope-bezel {
    position: relative;
    padding: 14px;
    border-radius: 16px;
    background: linear-gradient(160deg, #2c2c2e, #111112 40%, #1c1c1e);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      inset 0 -2px 3px #000,
      0 1px 0 rgb(255 255 255 / 0.12),
      0 4px 8px rgb(0 0 0 / 0.5);
  }

  .scope-tube {
    display: block;
    width: 640px;
    height: 400px;
    border-radius: 14px / 12px;
    background:
      radial-gradient(ellipse at 30% 12%, rgb(255 255 255 / 0.1), transparent 42%),
      radial-gradient(ellipse at 50% 50%, #0d2b1c, var(--scope-glass) 78%);
    box-shadow:
      inset 0 0 40px #000,
      0 0 0 2px #000;
  }

  .scope-corner {
    position: absolute;
    left: 30px;
    bottom: 22px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--scope-trace);
    opacity: 0.8;
  }

  .scope-corner-right {
    left: auto;
    right: 30px;
  }

  .scope-off {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-family: var(--font-mono);
    font-size: 15px;
    color: var(--scope-trace);
  }

  .scope-keys {
    display: flex;
    align-items: flex-end;
    gap: 28px;
    padding: 0 10px;
  }
</style>
