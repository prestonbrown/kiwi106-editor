<script module lang="ts">
  /** What forty years did to the controls, shown when the panel is aged. */
  const LOST_CAP = 'vcfCutoff';
  const WORN_KEYS: Record<string, string> = { 'Bank 6': 'is-askew', 'Patch 3': 'is-sunken' };
</script>

<script lang="ts">
  import { patchLocation, PATCHES_PER_GROUP } from '../../protocol/patch';
  import { app } from '../../state.svelte';
  import { cycle, max, panel, set, toggle, val, type PanelPage } from '../patchValues.svelte';
  import Bender from './Bender.svelte';
  import Fader from './Fader.svelte';
  import Keyboard from './Keyboard.svelte';
  import Knob from './Knob.svelte';
  import Led from './Led.svelte';
  import Nameplate from './Nameplate.svelte';
  import Wear from './Wear.svelte';
  import { layout, type PanelView } from '../layout.svelte';
  import SevenSeg from './SevenSeg.svelte';
  import SlotNames from '../SlotNames.svelte';
  import { ENV_DOWN, ENV_UP, GATE, PULSE, SAW, WAVES } from './icons';
  import { WriteKey } from './writeKey.svelte';

  // The instrument itself. Everything is placed in one coordinate space, 1900 units wide, measured
  // from the panel artwork; each layout is a window onto it.
  interface Props {
    view: PanelView;
    onpage: (page: 'sysex' | 'global') => void;
  }
  let { view, onpage }: Props = $props();

  // Medium and essential fold the sound controls into four stacked rows, without the printing for
  // functions the editor has elsewhere. Each slice is a window onto the full panel's coordinates.
  interface Slice {
    x: number;
    y: number;
    w: number;
    h: number;
    /** Where the slice's upper left corner lands. */
    toX: number;
    toY: number;
  }
  const compact = $derived(view !== 'full');
  const WHOLE = { w: 1854, h: 596, slices: [{ x: 23, y: 0, w: 1854, h: 596, toX: 0, toY: 0 }] as Slice[] };
  const FOLDED = {
    w: 508,
    h: 462,
    slices: [
      { x: 492, y: 28, w: 459, h: 126, toX: 24, toY: 0 }, // LFO, DCO, HPF
      { x: 949, y: 28, w: 487.4, h: 126, toX: 10, toY: 126 }, // VCF, VCA, ENV, chorus
      { x: 495, y: 156, w: 436, h: 98, toX: 36, toY: 255 }, // hold and bank keys
      { x: 931, y: 156, w: 503, h: 109, toX: 2, toY: 353 }, // display, patch and arpeggiator keys
    ] as Slice[],
  };
  const LOWER_Y = 155;
  const win = $derived(compact ? FOLDED : WHOLE);

  function sliceAt(x: number, y: number): Slice {
    if (!compact) return WHOLE.slices[0];
    const [upperA, upperB, lowerA, lowerB] = FOLDED.slices;
    return y < LOWER_Y ? (x < upperB.x ? upperA : upperB) : x < lowerB.x ? lowerA : lowerB;
  }
  /** Panel coordinates to where they are on screen, for a control at (x, y). */
  const px = (x: number, y: number) => x - sliceAt(x, y).x + sliceAt(x, y).toX;
  const py = (x: number, y: number) => y - sliceAt(x, y).y + sliceAt(x, y).toY;

  /** How far the key row and its legends move up, and the key mode row under it. */
  const rise = $derived(compact ? 14.5 : 0);
  const modeRise = $derived(compact ? 42 : 0);
  let fitWidth = $state(1854);
  let screenW = $state(1900);
  let screenH = $state(1000);
  /** Header, tabs and margins around the folded panel, with a mouse. */
  const CHROME_H = 128;
  /** The margin under the folded panel. */
  const FOOT_H = 13;
  let fit: HTMLDivElement;
  /** Finger-sized controls wrap the header and tabs onto more lines, so what is above the panel is measured. */
  let chromeH = $state(CHROME_H);
  $effect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return;
    const watch = new ResizeObserver(() => (chromeH = fit.getBoundingClientRect().top + scrollY + FOOT_H));
    watch.observe(document.body);
    return () => watch.disconnect();
  });
  const CHROME_W = 48;
  const zoom = $derived(
    compact
      ? Math.max(1.3, Math.min(2.1, (screenH - chromeH) / win.h, (screenW - CHROME_W) / win.w))
      : Math.min(1.8, fitWidth / win.w),
  );

  // ---- Geometry -------------------------------------------------------------------------------

  const BARS = [
    { x: 495, w: 79, text: '', mid: 534.5, pill: 58 },
    { x: 578, w: 326, text: 'DCO', mid: 741, pill: 72 },
    { x: 907, w: 41, text: 'HPF', mid: 927.5, pill: 36 },
    { x: 952, w: 187, text: 'VCF', mid: 1045.5, pill: 72 },
    { x: 1143, w: 62, text: 'VCA', mid: 1174, pill: 44 },
    { x: 1209, w: 124, text: '', mid: 1271, pill: 66 },
    { x: 1336, w: 99, text: 'CHORUS', mid: 1385.5, pill: 76 },
  ];
  const DIVIDERS = [493, 576, 905, 950, 1141, 1207, 1334, 1436];

  const TOP = 76;
  const BOTTOM = 134;
  type Scale = 'ten' | 'hpf' | 'level';
  const SCALES: Record<Scale, string[]> = {
    ten: ['10', '', '', '', '', '5', '', '', '', '', '0'],
    hpf: ['3', '2', '1', '0'],
    level: ['+5', '', '', '', '', '0', '', '', '', '', '-5'],
  };
  interface FaderSpot {
    x: number;
    label: string;
    id: string;
  }
  const FADERS = $derived<{ scale: Scale; at: FaderSpot[] }[]>([
    { scale: 'ten', at: [{ x: 519, label: 'RATE', id: `lfo${panel.slot}Rate` }, { x: 548, label: 'DELAY\nTIME', id: `lfo${panel.slot}Delay` }] },
    { scale: 'ten', at: [{ x: 692, label: 'LFO', id: 'dcoLfoAmount' }, { x: 721, label: 'PWM', id: 'pwmAmount' }] },
    { scale: 'ten', at: [{ x: 852, label: 'SUB', id: 'subLevel' }, { x: 880, label: 'NOISE', id: 'noiseLevel' }] },
    { scale: 'hpf', at: [{ x: 928, label: 'FREQ', id: 'hpf' }] },
    { scale: 'ten', at: [{ x: 975, label: 'FREQ', id: 'vcfCutoff' }, { x: 1003, label: 'RES', id: 'vcfResonance' }] },
    { scale: 'ten', at: [{ x: 1063, label: 'ENV', id: 'vcfEnvAmount' }, { x: 1091, label: 'LFO', id: 'vcfLfoAmount' }, { x: 1119, label: 'KYBD', id: 'vcfKeyAmount' }] },
    { scale: 'level', at: [{ x: 1186, label: 'LEVEL', id: 'vcaLevel' }] },
    {
      scale: 'ten',
      at: ['Attack', 'Decay', 'Sustain', 'Release'].map((s, i) => ({ x: 1230 + i * 27.3, label: s[0], id: `env${panel.slot}${s}` })),
    },
  ]);

  /** One fader group's printed scale lines, top to bottom. */
  function ticks(g: { scale: Scale; at: FaderSpot[] }) {
    const marks = SCALES[g.scale];
    const x0 = g.at[0].x - 10;
    const x1 = g.at[g.at.length - 1].x + 10;
    return marks.map((m, i) => ({ m, x0, x1, y: TOP + (i * (BOTTOM - TOP)) / (marks.length - 1) }));
  }

  const PITCH = 28.6;
  const BANK_X = 684;
  const PATCH_X = 1023;
  const KEY_W = 27.4;
  const KEY_Y = 218;

  const STEP_TAGS = ['REST', 'TIE', 'STEP\nBACK', 'STEP\nFWD', 'SET\nLENGTH', 'OVERDUB', 'INSERT\nSTEP', 'DELETE\nSTEP'];
  const PAGE_TAGS = [
    { text: 'ARP', color: 'red' },
    { text: 'SEQ', color: 'green' },
    { text: 'PATT', color: 'blue' },
    { text: 'SYSEX', color: 'teal' },
    { text: 'GBL', color: 'orange' },
  ];
  const GLOBAL_LEFT = ['MIDI\nRECEIVE', 'MIDI\nTRANS', 'MIDI\nSEQ', 'CLOCK\nSOURCE', '', 'SOFT\nTHRU', 'PROG\nCHANGE', 'CC\nENABLE'];
  const GLOBAL_RIGHT = ['SYSEX\nENABLE', 'TRANS\nCLOCK', 'ARP\nCLOCK', 'SEQ\nCLOCK', 'PATTERN\nCLOCK', 'PATTERN\nDEST', 'DYNAM\nMODE', 'PATCH\nRESTORE'];
  const SYSEX_RIGHT = ['SEND\nPATCH', 'SEND\nGROUP', 'SEND\nGLOBAL', 'SEND\nBUFFER', 'CURRENT\nSEQ', 'SEND\nALL SEQ', 'CURRENT\nPATT', 'SEND\nALL PATT'];
  const VOICES = ['1', '2', 'Legato', 'Staccato', 'Legato', 'Staccato'];

  const TABLES = [
    { x: 84, y: 176, title: 'Bank 4  MASTER CLOCK SOURCE', rows: ['01 = Internal', '02 = MIDI', '03 = Ext Sync In', '04 = Ext Sync In 24 PPQN', '05 = Ext Sync In 48 PPQN'] },
    { x: 84, y: 226, title: 'Bank 7-8  PROGRAM CHANGE & MIDI CC', rows: ['00 = Disabled', '01 = Receive Only', '02 = Transmit Only', '03 = Trans & Receive'] },
    {
      x: 206,
      y: 176,
      title: 'Patch 3-4  ARP & SEQ CLOCK',
      rows: ['01 = 1/2', '02 = 1/4', '03 = 1/8', '04 = 1/8 Half Swing', '05 = 1/8 Full Swing', '06 = 1/8 Triplets', '07 = 1/16', '08 = 1/16 Half Swing', '09 = 1/16 Full Swing', '10 = 1/16 Triplets', '11 = 1/32', '12 = 1/32 Triplets', '13 = 1/64'],
    },
    { x: 305, y: 176, title: 'Patch 5  PATTERN CLOCK', rows: ['01 = Arpeggiator', '02 = Sequencer'] },
    { x: 305, y: 205, title: 'Patch 6  PATTERN DESTINATION', rows: ['01 = VCF Cutoff', '02 = VCA Level', '03 = VCF & VCA'] },
    { x: 305, y: 241, title: 'Patch 7  DYNAMICS MODE', rows: ['00 = Off', '01 = Low', '02 = Mid', '03 = High'] },
    {
      x: 416,
      y: 169,
      title: 'LFO SYNC',
      rows: ['01 = Off / Free', '02 = Double Whole', '03 = Dotted Whole', '04 = Whole Note', '05 = 1/2 Dotted', '06 = 1/2', '07 = 1/4 Dotted', '08 = 1/4', '09 = 1/8 Dotted', '10 = 1/4 Triplets', '11 = 1/8', '12 = 1/8 Triplets', '13 = 1/16', '14 = 1/16 Triplets', '15 = 1/32', '16 = 1/32 Triplets', '17 = 1/64'],
    },
  ];

  // Where the Jupiter overlay words a legend differently for the same function.
  const JUPITER_WORDS: Record<string, string> = {
    'MIDI\nRECEIVE': 'MIDI\nIN #',
    'MIDI\nTRANS': 'MIDI\nOUT #',
    'MIDI\nSEQ': 'SEQ\nOUT #',
    'TRANS\nCLOCK': 'CLOCK\nTRANS',
    'PATTERN\nCLOCK': 'PATT\nCLOCK',
    'PATTERN\nDEST': 'PATT\nDESTIN',
    'DYNAM\nMODE': 'DYNAMIC\nMODE',
    'SEND\nSYSEX': 'SYSEX\nSEND',
    'LFO 1\nMODE': 'LFO -/+\nMODE',
    CREATE: 'EDIT /\nCREATE',
    'RECORD\nEDIT': 'EDIT /\nCREATE',
    'LENGTH\nERASE': 'SET\nLENGTH /\nERASE',
    'ON\nOFF': 'ON /\nOFF',
  };
  /** A legend as the current overlay prints it. */
  const printed = (s: string) => (layout.jupiter && JUPITER_WORDS[s]) || s;

  const bankCenter = (i: number) => BANK_X + i * PITCH + KEY_W / 2;
  const patchCenter = (i: number) => PATCH_X + i * PITCH + KEY_W / 2;

  // ---- Buttons that change what the 16 blue-gray keys do ----------------------------------------
  // On the synth these are held down; here one click arms them for the next key.

  type Latch = 'wave' | 'mode' | 'page' | 'group';
  let latch = $state<Latch | null>(null);
  const arm = (l: Latch) => () => (latch = latch === l ? null : l);

  const writeKey = new WriteKey();
  const loc = $derived(app.currentIndex === null ? null : patchLocation(app.currentIndex));
  /** Chosen with the keys and not loaded yet; a patch key loads it. Counted from 0. */
  let picked = $state<{ group: number; bank: number } | null>(null);
  const place = $derived(picked ?? { group: (loc?.group ?? 1) - 1, bank: (loc?.bank ?? 1) - 1 });
  const aimed = $derived(writeKey.target === null || writeKey.target === app.currentIndex ? null : patchLocation(writeKey.target));
  const digits = $derived(picked ? `${picked.bank + 1}-` : aimed ? `${aimed.bank}${aimed.patch}` : loc ? `${loc.bank}${loc.patch}${app.dirty ? '.' : ''}` : '--');

  function waveTag(lfo: 1 | 2, i: number) {
    if (i < 6) set(`lfo${lfo}Wave`)(i);
    else cycle(i === 6 ? `lfo${lfo}Mode` : `lfo${lfo}Sync`)();
  }

  function waveTagOn(lfo: 1 | 2, i: number): boolean {
    if (i < 6) return val(`lfo${lfo}Wave`) === i;
    return val(i === 6 ? `lfo${lfo}Mode` : `lfo${lfo}Sync`) !== 0;
  }

  let namesKey = $state<HTMLButtonElement>();
  let namesPop = $state<HTMLElement>();
  let namesOpen = $state(false);

  /** Puts the names popover under its key, or above it where there is no room below. */
  function placeNames() {
    if (!namesOpen || !namesKey || !namesPop) return;
    const key = namesKey.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = namesPop;
    const left = Math.max(8, Math.min(key.right - w, document.documentElement.clientWidth - w - 8));
    const below = key.bottom + 6;
    const top = below + h <= window.innerHeight || key.top - h - 6 < 0 ? below : key.top - h - 6;
    namesPop.style.left = `${left + window.scrollX}px`;
    namesPop.style.top = `${top + window.scrollY}px`;
  }

  function toggleNames(e: ToggleEvent) {
    namesOpen = e.newState === 'open';
  }

  // Runs after the panel has been redrawn at its new size, so the key is where it will stay.
  $effect(() => {
    void [zoom, screenW, screenH, fitWidth];
    placeNames();
  });

  function choosePage(i: number) {
    if (i < 3) panel.page = (i + 1) as PanelPage;
    else if (i < 5) onpage(i === 3 ? 'sysex' : 'global');
  }

  function bankKey(i: number) {
    if (latch === 'wave') waveTag(1, i);
    else if (latch === 'mode') i < VOICES.length && set('voiceMode')(i);
    else if (latch === 'page') choosePage(i);
    else if (latch === 'group') picked = { group: i, bank: place.bank };
    else picked = { group: place.group, bank: i };
    latch = null;
  }

  function patchKey(i: number) {
    if (latch === 'wave') {
      waveTag(2, i);
    } else {
      const index = place.group * PATCHES_PER_GROUP + place.bank * 8 + i;
      if (writeKey.armed) {
        writeKey.aim(index);
        picked = null;
      } else app
        .loadPatch(index)
        .then(() => (picked = null))
        .catch((e) => app.fail(e));
    }
    latch = null;
  }

  const writeTitle = $derived.by(() => {
    if (!writeKey.armed) return 'Write: press twice to store. In between, a patch key chooses another place';
    if (writeKey.target === null) return 'Choose a place with the patch keys';
    const { group, bank, patch } = patchLocation(writeKey.target);
    return `Press again to store in ${group}-${bank}-${patch}${writeKey.replaces ? ` and replace ${writeKey.replaces}` : ''}`;
  });

  // The three orange keys run whichever of the arpeggiator, sequencer or pattern the page selects.
  const RUNS = ['arpEnable', 'seqEnable', 'patternEnable'] as const;
  const run = $derived(RUNS[panel.page - 1]);
  const ARP_MODES = ['Up', 'Down', 'Up/Down', 'Random', 'As played'];
  /** LED code printed beside the arpeggiator: off, solid, one blink, two blinks, off. */
  const BLINK = ['', 'on', 'x1', 'x2', ''];
</script>

{#snippet text(x: number, y: number, s: string, size: number, opt?: { fill?: string; anchor?: 'start' | 'middle' | 'end'; weight?: number; lead?: number })}
  <text {x} {y} font-size={size} fill={opt?.fill ?? '#fff'} text-anchor={opt?.anchor ?? 'middle'} font-weight={opt?.weight ?? 600}>
    {#each s.split('\n') as line, i (i)}<tspan {x} dy={i ? (opt?.lead ?? size) : 0}>{line}</tspan>{/each}
  </text>
{/snippet}

{#snippet icon(x: number, y: number, d: string, scale = 1)}
  <path {d} transform="translate({x - 8 * scale} {y}) scale({scale})" class="synth-icon" />
{/snippet}

{#snippet key(x: number, color: 'cream' | 'orange' | 'blue', name: string, onclick: () => void, down = false, y = KEY_Y, disabled = false)}
  <button class={['synth-key', `synth-key-${color}`, layout.aged && WORN_KEYS[name], { 'is-down': down }]} style:left="{px(x, y)}px" style:top="{py(x, y)}px" style:width="{KEY_W}px" aria-label={name} title={name} aria-pressed={down} {disabled} {onclick}></button>
{/snippet}

{#snippet led(x: number, y: number, on: boolean, color: 'red' | 'green' = 'red', blink = '')}
  <span class={['synth-led', blink && `synth-led-${blink}`]} style:left="{px(x, y)}px" style:top="{py(x, y)}px"><Led {on} {color} /></span>
{/snippet}

<!-- A slide switch, or with `toggle` a metal bat switch where the overlay has one. -->
{#snippet lever(x: number, y: number, up: boolean, name: string, onchange: (up: boolean) => void, toggle = false)}
  <button class={['synth-lever', { 'is-bat': toggle && layout.jupiter }]} style:left="{px(x, y)}px" style:top="{py(x, y)}px" role="switch" aria-checked={up} aria-label={name} title={name} onclick={() => onchange(!up)}>
    <span class={['synth-lever-tip', { 'is-up': up }]}></span>
  </button>
{/snippet}

{#snippet fader(x: number, y: number, h: number, id: string, name: string)}
  <div class="synth-fader" style:left="{px(x, y)}px" style:top="{py(x, y)}px">
    <Fader bare capless={layout.aged && id === LOST_CAP} height={h} label={name} value={val(id)} max={max(id)} onchange={set(id)} />
  </div>
{/snippet}

{#snippet tag(x: number, y: number, w: number, h: number, color: string, label: string, on: boolean, onclick: () => void, path?: string)}
  <button class={['synth-tag', { 'is-on': on }]} style:left="{px(x, y)}px" style:top="{py(x, y)}px" style:width="{w}px" style:height="{h}px" style:--tag="var(--kiwi-tag-{color})" title={label.replace('\n', ' ')} aria-pressed={on} {onclick}>
    {#if path}<svg viewBox="0 0 16 9" class="synth-tag-icon"><path d={path} class="synth-icon" /></svg>{:else}{printed(label)}{/if}
  </button>
{/snippet}

{#snippet printing(slice: Slice)}
  <div class="synth-slice" style:left="{slice.toX}px" style:top="{slice.toY}px" style:width="{slice.w}px" style:height="{slice.h}px">
      <svg class="synth-print" style:left="{-slice.x}px" style:top="{-slice.y}px" viewBox="0 0 1900 596" aria-hidden="true">
        <!-- Rear jacks -->
        {#each [[104, 'LEVEL'], [146, 'MONO'], [205, 'STEREO'], [262, 'PHONES'], [308, 'PEDAL\nHOLD'], [345, 'EXT\nCLOCK'], [383, 'SAVE'], [421, 'LOAD'], [458, 'TUNE'], [1514, 'IN'], [1552, 'OUT'], [1599, 'THRU'], [1653, 'MEMORY\nPROTECT'], [1738, 'POWER']] as const as [x, s] (x)}
          {@render text(x, 12, s, 5.6)}
        {/each}
        {@render text(146, 23, 'OUTPUT', 6.5)}
        {@render text(1552, 23, 'MIDI', 6.5)}
        {#each [248, 288, 327, 364, 438, 476, 1436, 1631, 1673] as x (x)}<path d="M{x} 6 V26" class="synth-line" />{/each}

        <!-- Name block and wordmark -->
        <rect x="69" y="30" width="423" height="18" fill="#e9e8e4" />
        <rect x="67" y="150" width="425" height="4" fill="#e9e8e4" />
        <rect x="1437" y="30" width="397" height="18" fill="var(--synth-strip-blue)" />
        <rect x="1437" y="150" width="397" class="synth-rule-right" />
        <text x="1506" y="145" class="synth-wordmark" textLength="290" lengthAdjust="spacingAndGlyphs">KIWI-106</text>
        <text x="1508" y="173" font-size="14.5" font-weight="700" fill="#fff" textLength="289" lengthAdjust="spacingAndGlyphs">PROGRAMMABLE POLYPHONIC SYNTHESIZER</text>

        <!-- Parameter tables -->
        <path d="M75 166 H400" stroke="var(--synth-table-rule)" stroke-width="1.4" />
        {#each TABLES as t (t.title)}
          {@render text(t.x, t.y, t.title, 5.2, { fill: 'var(--kiwi-tag-orange)', anchor: 'start', weight: 700 })}
          {@render text(t.x + 8, t.y + 7.2, t.rows.join('\n'), 5.4, { fill: '#e6e6e8', anchor: 'start', weight: 500, lead: 6.7 })}
        {/each}
        {@render text(75, 288, 'PARAMETER SETTINGS', 9, { fill: 'var(--kiwi-tag-orange)', anchor: 'start', weight: 800 })}

        <!-- Section bars and dividers -->
        {#each BARS as b (b.x)}
          <rect x={b.x} y="30" width={b.w} height="18" fill="var(--kiwi-bar)" />
          {#if layout.jupiter}
            <path d="M{b.x} 39 h{b.w}" stroke="var(--kiwi-pill-bg)" />
            <rect x={b.mid - b.pill / 2} y="31.2" width={b.pill} height="15.6" rx="2.5" fill="var(--kiwi-pill-bg)" />
          {/if}
          {#if b.text === 'VCA' && layout.jupiter}
            {@render text(b.mid, 40.6, b.text, 11, { weight: 800 })}
            {@render text(b.mid, 45.6, 'GLOBAL EDIT', 4.6, { fill: 'var(--kiwi-ink-page2)', weight: 700 })}
          {:else if b.text}
            {@render text(b.mid, 44.5, b.text, 15, { weight: 800 })}
          {/if}
        {/each}
        <rect x="493" y="150" width="943" height="3" fill="var(--kiwi-red)" />
        {#each DIVIDERS as x (x)}<path d="M{x} 50 V148" class="synth-line synth-line-thick" />{/each}

        <!-- Fader scales -->
        {#each FADERS as g, gi (gi)}
          {#each ticks(g) as { m, x0, x1, y }, i (i)}
            <path d="M{m ? x0 - 1 : x0 + 2} {y} H{m ? x1 + 1 : x1 - 2}" class="synth-line" opacity={m ? 1 : 0.7} />
            {#if m}
              {@render text(x0 - 2, y + 2.2, m, 6.2, { anchor: 'end' })}
              {#if g.scale !== 'level'}{@render text(x1 + 2, y + 2.2, m, 6.2, { anchor: 'start' })}{/if}
            {/if}
          {/each}
          {#each g.at as f (f.x)}{@render text(f.x, f.label.includes('\n') ? 57 : f.label === 'SUB' ? 66 : 64, f.label, 7.4)}{/each}
        {/each}
        {@render text(1186, 146, 'PATTERN MIX', 4.8)}

        <!-- DCO -->
        {@render text(623, 63, 'RANGE', 7.4)}
        {#each ["16'", "8'", "4'"] as r, i (r)}{@render text(595.7 + i * 28.4, 76, r, 7.2)}{/each}
        <path d="M721 57 V53 H786 V57 M753 53 V78" class="synth-line" />
        {@render text(753, 86, 'LFO', 7)}
        {@render text(753, 126, 'MAN', 7)}
        {@render icon(786, 61, PULSE)}
        {@render icon(814, 61, SAW)}
        {@render icon(852, 51, PULSE, 0.85)}

        <!-- VCF, VCA -->
        <path d="M1033 80 V54 H1063 V57" class="synth-line" />
        {@render icon(1033, 83, ENV_UP, 0.85)}
        {@render icon(1033, 122, ENV_DOWN, 0.85)}
        {@render icon(1156, 77, ENV_UP, 0.85)}
        {@render text(1156, 92, 'ENV', 6.6)}
        {@render text(1156, 129, 'GATE', 6.6)}
        {@render icon(1156, 132, GATE, 0.85)}

        <!-- Chorus -->
        {@render text(1358, 70, 'OFF', 7.4)}
        {@render text(1386, 72, 'I', 8.5)}
        {@render text(1414, 72, 'II', 8.5)}
        <path d="M1358 74 V94" class="synth-line" />

        <!-- Lower row: links, boxes and legends -->
        {#if compact}
          <g stroke-width="1.3" fill="none" stroke="var(--kiwi-tag-blue)">
            <path d="M519 173 V188 M533 166.5 H684 M980 166.5 H1023" />
          </g>
          {@render plate(640, 166.5, 'LFO 1', 'blue')}
          {@render plate(967, 166.5, 'LFO 2', 'blue')}
          {@render box(505, 160, 27.4, 13, 'SELECT\nSHAPE', 'blue')}
        {:else}
        <g stroke-width="1.3" fill="none">
          <path d="M519 148 V163 M519 189 V203 M543 166.5 H684 M912 166.5 H1023 M1251 166.5 H1345" stroke="var(--kiwi-tag-blue)" />
          <path d="M548 148 V163" stroke="var(--kiwi-tag-red)" />
          <path d="M912 181 H1345" stroke="var(--kiwi-tag-green)" />
          <path d="M1314 187 V217" stroke="var(--kiwi-tag-blue)" />
          <path d="M1319 187 V217" stroke="var(--kiwi-tag-green)" />
          <path d="M1386 208 H1475" stroke="var(--kiwi-tag-red)" />
        </g>
        {#each [[640, 166.5, 'LFO 1', 'blue'], [955, 166.5, 'LFO 2', 'blue'], [1278, 166.5, 'PATT', 'blue'], [1278, 181, 'SEQ', 'green']] as const as [x, y, s, c] (`${x}${s}`)}{@render plate(x, y, s, c)}{/each}
        {#each [[505, 160, 27.4, 13, 'INT\nTEMPO', 'blue'], [534, 160, 27.4, 13, 'TAP\nTEMPO', 'blue'], [505, 174.5, 27.4, 15, 'SELECT\nSHAPE', 'blue'], [1303, 160, 27.4, 13, 'CREATE', 'blue'], [1303, 174.5, 27.4, 13, 'RECORD\nEDIT', 'green'], [1374, 160, 27.4, 13, 'CANCEL', 'blue'], [1402.5, 160, 27.4, 13, 'LENGTH\nERASE', 'blue'], [1374, 174.5, 27.4, 13, 'CANCEL', 'green'], [1402.5, 174.5, 27.4, 13, 'ERASE', 'green']] as const as [x, y, w, h, s, c] (`${x}-${y}`)}
          {@render box(x, y, w, h, s, c)}
        {/each}
        {#each STEP_TAGS as s, i (s)}{@render box(BANK_X + i * PITCH, 174.5, KEY_W, 13, s, 'green')}{/each}

        {#each GLOBAL_LEFT as s, i (i)}{#if s}{@render global(bankCenter(i), s)}{/if}{/each}
        {#each GLOBAL_RIGHT as s, i (i)}{@render global(patchCenter(i), s)}{/each}
        {#each SYSEX_RIGHT as s, i (i)}{@render text(patchCenter(i), 266, s, 5.3, { fill: 'var(--kiwi-tag-teal)', lead: 5.9 })}{/each}
        {#if layout.jupiter}
          {@render plate(967, 248, 'GLOBAL', 'orange', 30)}
        {:else}
          {@render text(967, 250, 'GLOBAL', 5.7, { fill: 'var(--kiwi-tag-orange)' })}
        {/if}
        {@render text(967, 268.5, 'SYSEX', 5.7, { fill: 'var(--kiwi-tag-teal)' })}
        <path d="M914 248 H952 M982 248 H1020" stroke="var(--kiwi-tag-orange)" stroke-width="0.9" />
        <path d="M982 266.5 H1020 M1254 266.5 H1300" stroke="var(--kiwi-tag-teal)" stroke-width="0.9" />
        {@render text(1316.7, 266, printed('SEND\nSYSEX'), 5.7, { fill: 'var(--kiwi-tag-teal)', lead: 5.9 })}

        {/if}
        <g transform="translate(0 {-rise})">
        {@render text(547, 196, 'CHORD\nMEM', 5.8, { lead: 5.8 })}
        {@render text(575, 196, 'KEY\nHOLD', 5.8, { lead: 5.8 })}
        {@render text(603, 211, 'PAGE', 7, { anchor: 'start' })}
        <path d="M603 214 H{BANK_X + 5 * PITCH - 2}" class="synth-line" opacity="0.8" />
        {@render text(671, 197.5, 'LFO 1', 6.4, { anchor: 'end' })}
        {@render text(671, 207.5, 'LFO 2', 6.4, { anchor: 'end' })}
        {#each Array(8) as _, i (i)}
          {@render text(bankCenter(i), 211.5, String(i + 1), 7.6)}
          {@render text(patchCenter(i), 211.5, String(i + 1), 7.6)}
        {/each}
        {@render text(955, 194, 'BANK', 6.2)}
        {@render text(983, 194, 'PATCH', 6.2)}
        <path d="M{patchCenter(0)} 203 V197.5 H1101 M1173 197.5 H{patchCenter(7)} V203" class="synth-line" />
        {@render text(1137, 200, 'SEQ / PATTERN', 7)}

        {@render text(518.7, 248, 'KEY\nTRANS', 7.4)}
        {@render text(547.4, 248, 'KEY\nMODE', 7.4)}
        {@render text(614, 246, 'MIDI PANIC', 5)}
        {@render text(657, 248, 'BANK\nGROUP', 7.4)}
        {@render text(1277.5, 249, 'MANUAL', 7.4)}
        {@render text(1316.7, 249, 'WRITE', 7.4)}
        {@render text(1358.6, 248, printed('ON\nOFF'), 5.8, { lead: 6 })}
        {@render text(1387.6, 248, 'ARP\nMODE', 5.8, { lead: 6 })}
        {@render text(1416, 248, 'OCTAVE\nRANGE', 5.8, { lead: 6 })}
        <rect x="1345" y="264" width="85" height="13" fill="var(--kiwi-tag-red)" />
        {@render text(1387.5, 273.4, 'ARPEGGIATOR', 7.6, { weight: 700 })}
        </g>
        <g transform="translate(0 {-modeRise})">
        {#if !compact}<path d="M547 266 V271 H682" class="synth-line" />{/if}
        {#each [[0, 'POLY', 'orange'], [2, 'UNISON', 'red'], [4, 'MONO', 'green']] as const as [i, s, c] (s)}
          <rect x={BANK_X + i * PITCH} y="279" width={2 * PITCH - 1.5} height="11" fill={s === 'POLY' ? 'var(--synth-poly)' : `var(--kiwi-tag-${c})`} />
          {@render text(BANK_X + (i + 1) * PITCH, 287.2, s, 7, { weight: 700 })}
        {/each}
        {@render text(900, 283, compact ? 'OFF: UNI\nLIT: ALL' : '00 = UNISON\n01 = UNI / POLY', 4.8, { anchor: 'start', lead: 5.6 })}
        </g>

        <!-- Arpeggiator LED code -->
        {@render text(1478, 206, 'MODE', 6, { anchor: 'start' })}
        {@render text(1478, 214, 'OFF = Up\nSOLID = Down\n1X = Up/Down\n2X = Random\nOFF = As Played', 5.2, { anchor: 'start', weight: 500, lead: 6.4 })}
        {@render text(1540, 206, 'RANGE', 6, { anchor: 'start' })}
        {@render text(1540, 214, 'OFF = 1 Octave\nSOLID = 2 Octave\n1X = 3 Octave', 5.2, { anchor: 'start', weight: 500, lead: 6.4 })}

        <!-- Bender block -->
        {@render text(121, 341, 'VOLUME', 8)}
        {@render text(185, 341, 'PORTAMENTO', 8)}
        {#each [121, 185] as cx (cx)}
          {#each Array(11) as _, i (i)}
            <path d="M{cx} 341.5 V347" transform="rotate({-150 + i * 30} {cx} 369)" class="synth-line" />
          {/each}
          {@render text(cx - 18, 396, '0', 7)}
          {@render text(cx + 19, 396, '10', 7)}
        {/each}
        <path d="M218 369 H224 V446 H217" class="synth-line" />
        {#each ['DCO', 'VCF', 'LFO'] as s, i (s)}{@render text(114 + i * 31.5, 415, s, 8)}{/each}
        {#each Array(11) as _, i (i)}<path d="M{i % 5 ? 104 : 101} {427 + i * 4.2} H{i % 5 ? 187 : 190}" class="synth-line" opacity={i % 5 ? 0.7 : 1} />{/each}
        {#each ['10', '5', '0'] as s, i (s)}{@render text(99, 429.2 + i * 21, s, 6.4, { anchor: 'end' })}{/each}
        {@render text(206, 427, 'OFF', 7.4)}
        {@render text(206, 474, 'ON', 7.4)}
        <path d="M114 478 V500 H149 V516 M145.5 478 V494 H155 V516 M177 478 V500 H161 V516 M158.5 505 L161 500 L163.5 505" class="synth-line" />
        {@render text(166, 511, 'LFO TRIG', 7.4, { anchor: 'start' })}
        {@render text(154, 528, 'BENDER', 8)}
        <path d="M116 566 H192 M121 563 L116 566 L121 569 M187 563 L192 566 L187 569" class="synth-line" />
      </svg>
  </div>
{/snippet}

<svelte:window bind:innerWidth={screenW} bind:innerHeight={screenH} />

<div class={['synth-fit', { 'is-compact': compact }]} bind:this={fit} bind:clientWidth={fitWidth}>
  <div class={['synth', { 'kp-plastic': compact }]} style:width="{win.w}px" style:height="{win.h}px" style:zoom>
      {#if compact}
        <!-- Section bars and red lines run the full width behind the folded rows -->
        {#each FOLDED.slices.slice(0, 2) as sl (sl.toY)}
          <div class="synth-band synth-band-bar" style:top="{30 - sl.y + sl.toY}px" style:height="18px"></div>
          <div class="synth-band" style:top="{150 - sl.y + sl.toY}px" style:height="3px"></div>
        {/each}
      {:else}
        <div class="synth-face kp-plastic"></div>
        <div class="synth-lip kp-plastic"></div>
        <div class="synth-cheek kp-plastic"></div>
        <div class="synth-cheek synth-cheek-right kp-plastic"></div>
        <div class="synth-nameplate"><Nameplate /></div>
      {/if}

      <!-- Everything silk-screened on the panel -->
      {#each win.slices as sl (sl.toY)}{@render printing(sl)}{/each}
      {#if layout.aged}<Wear {compact} w={win.w} h={win.h} />{/if}
      <!-- LFO and ENV bars pick which of the two the faders edit -->
      {#each [[495, 79, 'LFO'], [1209, 124, 'ENV']] as const as [x, w, s] (s)}
        <div class="synth-pages" style:left="{px(x, 30)}px" style:top="{py(x, 30)}px" style:width="{w}px">
          {#each [1, 2] as const as n (n)}
            <button class={['synth-page', { 'is-on': panel.slot === n }]} aria-pressed={panel.slot === n} onclick={() => (panel.page = n)}>
              {s}-{n} <small class="synth-page-{n}">{n === 1 ? 'PAGE 1' : 'PAGE 2 & 3'}</small>
            </button>
          {/each}
        </div>
      {/each}

      <!-- Faders and switches -->
      {#each FADERS as g, gi (gi)}
        {#each g.at as f (f.id)}{@render fader(f.x, TOP - 6, BOTTOM - TOP + 12, f.id, f.label)}{/each}
      {/each}
      {@render lever(753, 104, val('pwmSource') !== 0, 'Pulse width: LFO or manual', (up) => set('pwmSource')(up ? 1 : 0))}
      {@render lever(1033, 105, val('vcfEnvPolarity') === 0, 'VCF envelope: normal or inverted', (up) => set('vcfEnvPolarity')(up ? 0 : 1))}
      {@render lever(1156, 108, val('vcaGate') === 0, 'VCA: envelope or gate', (up) => set('vcaGate')(up ? 0 : 1))}

      <!-- Upper keys -->
      {#each ["16'", "8'", "4'"] as r, i (r)}
        {@render key(582 + i * 28.4, 'cream', `Range ${r}`, () => set('dcoRange')(i), false, 95)}
        {@render led(595.7 + i * 28.4, 85, val('dcoRange') === i)}
      {/each}
      {@render key(772, 'cream', 'Pulse wave', toggle('dcoPulse'), false, 95)}
      {@render key(800.4, 'cream', 'Saw wave', toggle('dcoSaw'), false, 95)}
      {@render led(785.7, 85, val('dcoPulse') === 1)}
      {@render led(814.1, 85, val('dcoSaw') === 1)}
      {@render key(1345, 'cream', 'Chorus off', () => set('chorus')(0), false, 95)}
      {@render key(1373.6, 'orange', 'Chorus I', () => set('chorus')(1), false, 95)}
      {@render key(1402.2, 'orange', 'Chorus II', () => set('chorus')(2), false, 95)}
      {@render led(1387.3, 85, val('chorus') === 1)}
      {@render led(1415.9, 85, val('chorus') === 2)}

      <!-- Printed boxes that set something -->
      {#each Array(8) as _, i (i)}
        {@render tag(BANK_X + i * PITCH, 160, KEY_W, 13, 'blue', i === 6 ? 'LFO 1\nMODE' : i === 7 ? 'SYNC' : 'LFO 1 wave', waveTagOn(1, i), () => waveTag(1, i), WAVES[i])}
        {@render tag(PATCH_X + i * PITCH, 160, KEY_W, 13, 'blue', i === 6 ? 'LFO 2\nMODE' : i === 7 ? 'SYNC' : 'LFO 2 wave', waveTagOn(2, i), () => waveTag(2, i), WAVES[i])}
      {/each}
      {#each PAGE_TAGS as p, i (p.text)}
        {@render tag(BANK_X + i * PITCH + 1, 190 - rise, KEY_W - 2, 9, p.color, p.text, panel.page === i + 1, () => choosePage(i))}
      {/each}
      {@render tag(1345, 160, KEY_W, 13, 'blue', compact ? 'PATT\nSTART' : 'START\nSTOP', val('patternEnable') === 1, toggle('patternEnable'))}
      {@render tag(compact ? 1373.6 : 1345, compact ? 160 : 174.5, KEY_W, 13, 'green', compact ? 'SEQ\nSTART' : 'START\nSTOP', val('seqEnable') === 1, toggle('seqEnable'))}
      <button
        bind:this={namesKey}
        class={['synth-tag', { 'is-on': namesOpen }]}
        style:left="{px(compact ? 1402.2 : 1432, 160)}px"
        style:top="{py(compact ? 1402.2 : 1432, 160)}px"
        style:width="{compact ? KEY_W : 40}px"
        style:height="{compact ? 13 : 27.5}px"
        style:--tag="var(--kiwi-tag-blue)"
        popovertarget="synth-names"
        title="Pattern and sequence names"
      >NAMES</button>
      {@render tag(870, 277 - modeRise, 27, 12, 'red', 'DETUNE\nMODE', val('detuneScope') === 1, toggle('detuneScope'))}
      {#each VOICES as v, i (i)}
        <button class={['synth-voice', { 'is-on': val('voiceMode') === i }]} style:top="{py(BANK_X, 268) - modeRise}px" style:left="{px(BANK_X + i * PITCH, 268)}px" style:width="{KEY_W}px" aria-pressed={val('voiceMode') === i} title="Key mode: {['Poly', 'Unison', 'Mono'][i >> 1]} {v}" onclick={() => set('voiceMode')(i)}>{v}</button>
      {/each}

      <!-- Lower keys -->
      <div class="synth-row" style:top="{-rise}px">
      {@render key(505, 'orange', 'Key transpose: then press a wave key', arm('wave'), latch === 'wave')}
      {@render key(533.7, 'cream', 'Key mode: then press 1 to 6', arm('mode'), latch === 'mode')}
      {@render key(562.3, 'cream', 'Key hold', toggle('hold'))}
      {@render led(518.7, 209, latch === 'wave')}
      {@render led(547.4, 209, latch === 'mode')}
      {@render led(576, 209, val('hold') === 1)}
      {@render key(600.5, 'blue', 'Page: then press 1 to 5', arm('page'), latch === 'page')}
      {@render key(643.5, 'cream', 'Bank group: then press 1 to 8', arm('group'), latch === 'group')}
      {@render led(677, 195.5, panel.slot === 1)}
      {@render led(677, 205.5, panel.slot === 2, 'green')}
      {#each Array(8) as _, i (i)}
        {@render key(BANK_X + i * PITCH, 'blue', `Bank ${i + 1}`, () => bankKey(i))}
        {@render key(PATCH_X + i * PITCH, 'blue', `Patch ${i + 1}`, () => patchKey(i), false, KEY_Y, app.jobRunning && latch !== 'wave')}
      {/each}
      <div class="synth-digits" style:left="{px(937, 199)}px" style:top="{py(937, 199)}px" title={aimed ? `Group ${aimed.group}` : loc ? `Group ${place.group + 1}` : ''}><SevenSeg text={digits} /></div>
      {@render key(1264, 'cream', 'Manual: reload the sound from the synth', () => app.loadEditBuffer().catch((e) => app.fail(e)), false, KEY_Y, app.jobRunning)}
      {@render key(1303, 'orange', writeTitle, () => writeKey.press(), writeKey.armed)}
      {#if writeKey.armed}<span class="synth-again" style:left="{px(1303, 208)}px" style:top="{py(1303, 208)}px">{writeKey.target === null ? 'WHERE?' : 'AGAIN'}</span>{/if}
      {@render key(1345, 'orange', 'On / off', toggle(run))}
      {@render key(1373.6, 'orange', `Arpeggiator mode: ${ARP_MODES[val('arpMode')]}`, cycle('arpMode'))}
      {@render key(1402.2, 'orange', `Arpeggiator range: ${val('arpOctaves') + 1} octaves`, cycle('arpOctaves'))}
      {@render led(1358.7, 208, val(run) === 1)}
      {@render led(1387.3, 208, BLINK[val('arpMode')] !== '', 'red', BLINK[val('arpMode')])}
      {@render led(1415.9, 208, val('arpOctaves') > 0, 'red', BLINK[val('arpOctaves')])}
      </div>

      {#if view === 'full'}
        <div class="synth-bender-block kp-plastic">
          <div class="synth-volume" title="Volume is set on the synth itself"></div>
          <div class="synth-porta"><Knob label="Portamento" value={val('portamentoRate')} max={max('portamentoRate')} onchange={set('portamentoRate')} /></div>
          <div class="synth-bender"><Bender onbend={(a) => app.pitchBend(a)} /></div>
        </div>
        {@render fader(114, 421, 54, 'dcoBendAmount', 'Bender to DCO')}
        {@render fader(145.5, 421, 54, 'vcfBendAmount', 'Bender to VCF')}
        {@render fader(177, 421, 54, 'dcoBendLfoAmount', 'Bender to LFO')}
        {@render lever(206, 448, !app.portamentoOn, 'Portamento: off or on', (up) => app.setPortamento(!up), true)}
        <div class={['synth-keys', { 'is-yellowed': layout.aged }]}><Keyboard noteOn={(n) => app.noteOn(n)} noteOff={(n) => app.noteOff(n)} /></div>
      {/if}
  </div>
  <!-- Outside the zoomed panel, so it keeps one size in every layout. -->
  <div bind:this={namesPop} id="synth-names" class="synth-names kp-plastic" popover="auto" role="dialog" aria-label="Pattern and sequence" ontoggle={toggleNames}>
    <h3 class="kp-bar kp-bar-small synth-names-title"><span class="kp-bar-pill">SEQUENCE / PATTERN</span></h3>
    <SlotNames switches />
  </div>
</div>

{#snippet plate(x: number, y: number, s: string, c: string, w = 26)}
  <rect x={x - w / 2} y={y - 5} width={w} height="10" rx="1.5" fill="var(--synth-plate-bg)" stroke="var(--kiwi-tag-{c})" stroke-width="1.3" />
  {@render text(x, y + 2.2, s, 6, { fill: 'var(--synth-plate-ink)' })}
{/snippet}

<!-- A global setting's name under its key: orange ink, or an orange tile on the Jupiter overlay. -->
{#snippet global(x: number, s: string)}
  {#if layout.jupiter}<rect x={x - KEY_W / 2} y="240.6" width={KEY_W} height="15" rx="1" fill="var(--kiwi-tag-orange)" />{/if}
  {@render text(x, 247, printed(s), 5.3, { fill: layout.jupiter ? 'var(--kiwi-print)' : 'var(--kiwi-tag-orange)', lead: 5.9 })}
{/snippet}

{#snippet box(x: number, y: number, w: number, h: number, s: string, c: string)}
  <rect {x} {y} width={w} height={h} rx="1" fill="var(--kiwi-tag-{c})" />
  {const words = $derived(printed(s))}
  {const lines = $derived(words.split('\n').length)}
  <!-- Three lines only fit set tighter. -->
  {const lead = $derived(lines > 2 ? 4.2 : 5.2)}
  {@render text(x + w / 2, y + h / 2 + (lines > 2 ? 1.5 : 2) - (lines - 1) * (lead / 2), words, lines > 2 ? 4.4 : 5.2, { lead })}
{/snippet}

<style>
  /* Placed by script beside its key */
  .synth-names-title {
    margin-bottom: 8px;
  }

  .synth-names {
    position: absolute;
    inset: auto;
    margin: 0;
    padding: 10px;
    border: 0;
    border-radius: 4px;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.7);
  }

  .synth-fit {
    width: 100%;
  }

  .synth {
    position: relative;
    margin: 0 auto;
    overflow: hidden;
    border-radius: 5px;
    box-shadow:
      0 26px 50px rgb(0 0 0 / 0.6),
      0 8px 16px rgb(0 0 0 / 0.5);
  }

  .synth-fit.is-compact {
    width: auto;
    flex: none;
  }

  .synth-band {
    position: absolute;
    left: 0;
    right: 0;
    background: var(--kiwi-red);
  }

  .synth-band-bar {
    background: var(--synth-band-line), var(--kiwi-bar);
  }

  .synth-rule-right {
    height: var(--synth-rule-right-h);
    fill: var(--synth-rule-right);
  }

  .synth-slice {
    position: absolute;
    overflow: hidden;
    pointer-events: none;
  }

  /* Textured, faintly blue panel lit from above */
  .synth-face {
    position: absolute;
    left: 40px;
    top: 0;
    width: 1773px;
    height: 298px;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.16);
  }

  /* The gray plastic edge that slopes down to the keys */
  .synth-lip.kp-plastic {
    position: absolute;
    left: 40px;
    top: 298px;
    width: 1773px;
    height: 20px;
    --plastic: var(--kiwi-lip);
    --plastic-shade: linear-gradient(180deg, var(--synth-lip-hi) 0, var(--synth-lip-mid) 9%, transparent 40%, rgb(0 0 0 / 0.55) 100%);
  }

  .synth-cheek.kp-plastic {
    position: absolute;
    top: 0;
    width: 40px;
    height: 596px;
    --plastic: var(--synth-cheek);
    --plastic-shade: linear-gradient(90deg, rgb(0 0 0 / 0.6), rgb(255 255 255 / 0.06) 50%, transparent 85%, #000);
  }

  .synth-cheek-right {
    left: 1813px;
    transform: scaleX(-1);
  }

  .synth-print {
    position: absolute;
    width: 1900px;
    height: 596px;
    pointer-events: none;
    z-index: var(--z-raised);
    font-family: var(--font-print);
    letter-spacing: 0.01em;
  }

  .synth-line {
    fill: none;
    stroke: #f1f1ef;
    stroke-width: 0.9;
  }

  .synth-line-thick {
    stroke-width: 1.8;
  }

  .synth-icon {
    fill: none;
    stroke: #fff;
    stroke-width: 1.1;
    stroke-linejoin: round;
  }

  .synth-wordmark {
    font-family: var(--font-wordmark);
    font-size: 40px;
    font-weight: 900;
    fill: #fff;
  }

  .synth-nameplate {
    position: absolute;
    left: 59px;
    top: 66px;
    width: 390px;
    z-index: var(--z-raised);
  }

  .synth-pages {
    position: absolute;
    height: 18px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    z-index: var(--z-raised);
  }

  .synth-page {
    height: 8px;
    padding: 0;
    background: none;
    box-shadow: none;
    font-family: var(--font-print);
    font-size: 8px;
    line-height: 8px;
    font-weight: 800;
    color: #fff;
    opacity: 0.5;
  }

  .synth-page small {
    font-size: 5.4px;
    font-weight: 700;
  }

  .synth-page-1 {
    color: var(--synth-page1-ink);
  }

  .synth-page-2 {
    color: var(--synth-page2-ink);
  }

  .synth-page.is-on {
    opacity: 1;
  }

  .synth-page:active:not(:disabled),
  .synth-voice:active:not(:disabled) {
    transform: none;
    box-shadow: none;
  }

  .synth-fader,
  .synth-led,
  .synth-lever {
    position: absolute;
    z-index: var(--z-raised);
  }

  .synth-fader {
    transform: translateX(-50%);
  }

  .synth-led {
    display: flex;
    transform: translate(-50%, -50%) scale(0.72);
  }

  .synth-led-x1 {
    animation: synth-blink-1 1.2s steps(1) infinite;
  }

  .synth-led-x2 {
    animation: synth-blink-2 1.2s steps(1) infinite;
  }

  @keyframes synth-blink-1 {
    0% {
      opacity: 1;
    }
    20%,
    100% {
      opacity: 0.25;
    }
  }

  @keyframes synth-blink-2 {
    0%,
    30% {
      opacity: 1;
    }
    15%,
    45%,
    100% {
      opacity: 0.25;
    }
  }

  /* Flat-topped square key standing in a black cutout */
  .synth-key {
    --face: var(--kiwi-btn-white);
    --edge: var(--kiwi-btn-white-lo);
    position: absolute;
    height: 20px;
    padding: 0;
    border-radius: 0.5px;
    z-index: var(--z-raised);
    background: linear-gradient(180deg, rgb(255 255 255 / 0.28), rgb(255 255 255 / 0.04) 45%, rgb(0 0 0 / 0.08)), var(--face);
    box-shadow:
      inset 0 0.8px 0 rgb(255 255 255 / 0.55),
      inset 0.6px 0 0 rgb(255 255 255 / 0.25),
      inset 0 -1.8px 0 var(--edge),
      0 0 0 1px #0b0b0c,
      0 3px 4px 0.5px rgb(0 0 0 / 0.5);
  }

  .synth-key-orange {
    --face: var(--kiwi-btn-orange);
    --edge: var(--kiwi-btn-orange-lo);
  }

  .synth-key-blue {
    --face: var(--kiwi-btn-blue);
    --edge: var(--kiwi-btn-blue-lo);
  }

  .synth-key.is-down,
  .synth-key:active:not(:disabled) {
    transform: none;
    filter: brightness(0.86);
    box-shadow:
      inset 0 1.6px 2px rgb(0 0 0 / 0.45),
      0 0 0 1px #0b0b0c;
  }

  /* Broken clip: the key sits crooked in its hole */
  .synth-key.is-askew,
  .synth-key.is-askew:active:not(:disabled) {
    transform: translate(0.5px, 0.8px) rotate(-4deg);
  }

  /* Tired spring: the key never comes all the way back up */
  .synth-key.is-sunken {
    transform: translateY(0.8px) rotate(1deg) scale(0.95);
    filter: brightness(0.9);
    box-shadow:
      inset 0 2.4px 2.4px rgb(0 0 0 / 0.5),
      inset 1px 0 1px rgb(0 0 0 / 0.3),
      0 0 0 1.4px #050506;
  }

  .synth-lever {
    width: 12px;
    height: 22px;
    padding: 0;
    transform: translate(-50%, -50%);
    border-radius: 1px;
    background: linear-gradient(90deg, #000, #18181a 50%, #050506);
    box-shadow:
      inset 0 1.5px 3px #000,
      0 0.8px 0 rgb(255 255 255 / 0.25);
  }

  .synth-lever:active:not(:disabled) {
    transform: translate(-50%, -50%);
  }

  .synth-lever-tip {
    position: absolute;
    left: 1.5px;
    right: 1.5px;
    bottom: 1.5px;
    height: 9.5px;
    border-radius: 1px;
    background: linear-gradient(180deg, #77787c, #2c2d30 35%, #0f0f11);
    box-shadow:
      inset 0 1.4px 0 #f4f3ee,
      0 1.5px 2px rgb(0 0 0 / 0.7);
    transition: bottom 80ms ease-out;
  }

  .synth-lever-tip.is-up {
    bottom: 11px;
  }

  /* Bat toggle: a chrome lever leaning out of a threaded collar toward the chosen legend */
  .synth-lever.is-bat {
    width: 17px;
    height: 27px;
    border-radius: 1.5px;
    background: var(--bat-well);
  }

  /* The collar: a hex nut around a dark pivot hole */
  .synth-lever.is-bat::before {
    content: '';
    position: absolute;
    left: 2.5px;
    top: 7.5px;
    width: 12px;
    height: 12px;
    clip-path: polygon(25% 3%, 75% 3%, 100% 50%, 75% 97%, 25% 97%, 0 50%);
    background: var(--bat-collar);
  }

  /* The round tip, leaning toward the chosen legend and a little to the left */
  .is-bat .synth-lever-tip,
  .is-bat .synth-lever-tip.is-up {
    left: 2px;
    right: auto;
    bottom: auto;
    top: 18px;
    width: 9.5px;
    height: 9.5px;
    border-radius: 50%;
    background: var(--bat-tip);
    box-shadow:
      inset 0 -0.6px 0.8px var(--bat-shade),
      2px 2px 2.5px var(--bat-shade);
    transition: top 80ms ease-out;
  }

  .is-bat .synth-lever-tip.is-up {
    top: -1px;
    box-shadow:
      inset 0 -0.6px 0.8px var(--bat-shade),
      2px 5px 2.5px var(--bat-shade);
  }

  /* The shaft, widening from the collar out to the tip */
  .is-bat .synth-lever-tip::before {
    content: '';
    position: absolute;
    left: 2.8px;
    bottom: 8.6px;
    width: 5px;
    height: 7px;
    clip-path: polygon(20% 0, 80% 0, 100% 100%, 0 100%);
    background: var(--bat-shaft);
    transform: skewX(-20deg);
    transform-origin: bottom;
  }

  .is-bat .synth-lever-tip.is-up::before {
    top: 8.6px;
    bottom: auto;
    clip-path: polygon(0 0, 100% 0, 80% 100%, 20% 100%);
    transform: skewX(20deg);
    transform-origin: top;
  }

  /* Printed boxes: the lit one shows the current setting */
  .synth-tag {
    position: absolute;
    display: grid;
    place-items: center;
    /* The capitals sit high in their line, so a pixel above centers them. */
    padding: 1px 0 0;
    border-radius: 1px;
    z-index: var(--z-raised);
    background: var(--tag);
    box-shadow: none;
    font-family: var(--font-print);
    font-size: 5.2px;
    line-height: 1;
    font-weight: 600;
    white-space: pre-line;
    text-align: center;
    color: #fff;
  }

  .synth-tag:active:not(:disabled) {
    transform: none;
    box-shadow: none;
  }

  .synth-tag.is-on {
    filter: brightness(1.3);
    box-shadow:
      0 0 0 1px #fff,
      0 0 6px 1px var(--tag);
  }

  .synth-tag-icon {
    width: 16px;
    height: 9px;
  }

  .synth-voice {
    position: absolute;
    height: 10px;
    padding: 0;
    z-index: var(--z-raised);
    background: none;
    box-shadow: none;
    border-radius: 1px;
    font-family: var(--font-print);
    font-size: 6px;
    line-height: 10px;
    font-weight: 600;
    color: #fff;
  }

  .synth-voice.is-on {
    background: #fff;
    color: var(--kiwi-panel-lo);
  }

  .synth-digits {
    position: absolute;
    z-index: var(--z-raised);
    transform: scale(0.9);
    transform-origin: top left;
  }

  .synth-row {
    position: absolute;
    left: 0;
  }

  .synth-again {
    position: absolute;
    width: 27px;
    z-index: var(--z-raised);
    font-size: 6px;
    font-weight: 700;
    text-align: center;
    color: var(--kiwi-ink-page2);
  }

  .synth-bender-block.kp-plastic {
    position: absolute;
    left: 40px;
    top: 318px;
    width: 164px;
    height: 278px;
    --plastic: var(--kiwi-lip);
    --plastic-shade: linear-gradient(180deg, rgb(0 0 0 / 0.35), rgb(255 255 255 / 0.06) 10%, transparent 80%, rgb(0 0 0 / 0.3) 94%, rgb(0 0 0 / 0.6));
    box-shadow: inset -2px 0 3px rgb(0 0 0 / 0.5);
  }

  .synth-volume,
  .synth-porta,
  .synth-bender {
    position: absolute;
  }

  .synth-porta {
    left: 103px;
    top: 32px;
  }

  .synth-volume {
    left: 39px;
    top: 32px;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background:
      linear-gradient(#fff, #fff) 50% 2px / 2px 13px no-repeat,
      var(--knob-face);
    box-shadow: 0 5px 7px rgb(0 0 0 / 0.6);
  }

  .synth-bender {
    left: 48px;
    top: 219px;
  }

  /* Old keys yellow unevenly, more toward the low end by the window */
  .synth-keys.is-yellowed::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: var(--z-raised);
    mix-blend-mode: multiply;
    background:
      var(--kiwi-patina-aged) 0 0 / 1400px 640px,
      linear-gradient(90deg, #f3e8cb, #f8f1de 45%, #f5ebd2);
    background-blend-mode: soft-light;
  }

  .synth-keys {
    position: absolute;
    left: 205px;
    top: 318px;
    width: 1607px;
    height: 274px;
  }
</style>
