<script lang="ts">
  import { ledBin } from './ledBin';

  // Red 7-segment LED digits behind a smoked window, like the PATCH BANK NUMBER display.
  interface Props {
    /** Characters to show: digits, '-', ' ', with '.' after a character lighting its decimal point. */
    text: string;
  }
  let { text }: Props = $props();

  // Segment order a b c d e f g
  const GLYPHS: Record<string, string> = {
    '0': '1111110',
    '1': '0110000',
    '2': '1101101',
    '3': '1111001',
    '4': '0110011',
    '5': '1011011',
    '6': '1011111',
    '7': '1110000',
    '8': '1111111',
    '9': '1111011',
    '-': '0000001',
    ' ': '0000000',
    P: '1100111',
    E: '1001111',
    r: '0000101',
    o: '0011101',
    d: '0111101',
    u: '0011100',
  };

  // One level per segment, for up to eight digits.
  const bins = Array.from({ length: 8 * 7 }, ledBin);

  const cells = $derived.by(() => {
    const out: { segs: string; dot: boolean }[] = [];
    for (const ch of text) {
      if (ch === '.' && out.length) out[out.length - 1].dot = true;
      else out.push({ segs: GLYPHS[ch] ?? GLYPHS[' '], dot: false });
    }
    return out;
  });

  // Slanted segment polygons in a 40x70 box.
  const SEG = [
    'M10,3 L34,3 L30,9 L14,9 Z',
    'M35,5 L37,33 L32,30 L31,10 Z',
    'M36,37 L34,65 L29,60 L31,40 Z',
    'M6,67 L30,67 L26,61 L10,61 Z',
    'M5,37 L3,63 L8,60 L10,40 Z',
    'M7,5 L5,33 L10,30 L12,10 Z',
    'M9,35 L13,32 L31,32 L35,35 L31,38 L13,38 Z',
  ];
</script>

<div class="seven-seg" role="img" aria-label={text}>
  {#each cells as c, i (i)}
    <svg class="seven-seg-digit" viewBox="0 0 46 70">
      {#each SEG as d, s (s)}
        <path {d} class={c.segs[s] === '1' ? 'is-lit' : 'is-dark'} style:--led-bin={bins[(i * 7 + s) % bins.length]} />
      {/each}
      <circle cx="40" cy="65" r="3.2" class={c.dot ? 'is-lit' : 'is-dark'} style:--led-bin={bins[(i * 5 + 3) % bins.length]} />
    </svg>
  {/each}
</div>

<style>
  .seven-seg {
    display: inline-flex;
    gap: 3px;
    padding: 7px 9px;
    border-radius: 3px;
    background:
      linear-gradient(160deg, rgb(255 255 255 / 0.1) 0%, rgb(255 255 255 / 0) 35%),
      radial-gradient(ellipse at 50% 60%, var(--kiwi-seg-glow), var(--kiwi-seg-bg) 75%);
    box-shadow:
      inset 0 2px 6px #000,
      inset 0 0 0 1px #000,
      0 1px 0 rgb(255 255 255 / 0.18);
  }

  .seven-seg-digit {
    width: 22px;
    height: 34px;
    overflow: visible;
  }

  .is-lit {
    fill: var(--kiwi-seg-on);
    filter: brightness(var(--led-bin)) drop-shadow(0 0 2px var(--kiwi-seg-on)) drop-shadow(0 0 5px var(--kiwi-seg-halo));
  }

  .is-dark {
    fill: var(--kiwi-seg-off);
  }
</style>
