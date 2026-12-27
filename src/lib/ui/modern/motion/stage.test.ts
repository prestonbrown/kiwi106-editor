import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// A page: whether it is in sight, whether less motion is asked for, and its frames, drawn one at a time by hand.
const page = vi.hoisted(() => {
  const stored = new Map<string, string>();
  const heard = new Map<string, () => void>();
  const p = {
    hidden: false,
    calm: false,
    now: 0,
    /** The frame asked for and not yet drawn. */
    next: null as null | ((at: number) => void),
    hide: (hidden: boolean) => ((p.hidden = hidden), heard.get('page')!()),
    calmDown: (calm: boolean) => ((p.calm = calm), heard.get('motion')!()),
  };
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
  vi.stubGlobal('document', {
    get hidden() {
      return p.hidden;
    },
    addEventListener: (_: string, f: () => void) => heard.set('page', f),
  });
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return p.calm;
    },
    addEventListener: (_: string, f: () => void) => heard.set('motion', f),
  }));
  vi.stubGlobal('requestAnimationFrame', (f: (at: number) => void) => ((p.next = f), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (p.next = null));
  return p;
});

import { PATCH_PARAM_BY_ID } from '../../../protocol/patch';
import { app } from '../../../state.svelte';
import { stage } from './stage.svelte';

const set = (id: string, v: number) => app.setPatchParam(PATCH_PARAM_BY_ID.get(id)!, v);

/** Draws frames for `seconds`, or until none is asked for, and returns how many were drawn. */
function run(seconds: number, gap = 20): number {
  let drawn = 0;
  const end = page.now + seconds * 1000;
  while (page.next && page.now < end) {
    const frame = page.next;
    page.next = null;
    page.now += gap;
    frame(page.now);
    drawn++;
  }
  page.now = end;
  return drawn;
}

describe('the moving drawings', () => {
  const moving: boolean[] = [];
  let remove: () => void;

  beforeAll(async () => {
    await app.connectDemo();
    vi.spyOn(performance, 'now').mockImplementation(() => page.now);
    remove = stage.add((f) => moving.push(!f.still));
  });

  afterEach(() => {
    page.hide(false);
    page.calmDown(false);
    app.noteOff(60);
    run(30);
  });

  afterAll(() => app.disconnect());

  /** A note from the synth itself. */
  const fromSynth = (note: number, on: boolean) => (stage as unknown as { note(n: number, on: boolean): void }).note(note, on);

  it('stop when a key held as the arpeggiator is turned on is let go', () => {
    app.noteOn(60);
    set('arpEnable', 1);
    app.noteOff(60);
    run(30);
    set('arpEnable', 0);
    expect(page.next).toBeNull();
  });

  it('forget the notes of a synth that went while the page was out of sight', async () => {
    fromSynth(62, true);
    run(1);
    page.hide(true);
    app.disconnect();
    await app.connectDemo();
    page.hide(false);
    expect(run(1)).toBeLessThanOrEqual(2);
  });

  it('do not run with nothing to draw, and pick up when a drawing comes back', () => {
    remove();
    app.noteOn(60);
    expect(run(1)).toBe(0);
    remove = stage.add((f) => moving.push(!f.still));
    expect(run(1)).toBeGreaterThan(20);
    remove();
    expect(run(1)).toBeLessThanOrEqual(2);
    remove = stage.add((f) => moving.push(!f.still));
  });

  it('are drawn 30 times a second on a faster screen, whatever its rate', () => {
    for (const hz of [50, 75, 144]) {
      app.noteOn(60);
      run(1, 1000 / hz);
      const drawn = moving.length;
      run(2, 1000 / hz);
      expect((moving.length - drawn) / 2).toBeGreaterThan(28);
      expect((moving.length - drawn) / 2).toBeLessThan(32);
    }
  });

  it('show an LFO running after a change to that LFO, and not after another edit', () => {
    const watch = stage.lfoWatch(1);
    watch();
    expect(run(10)).toBeGreaterThan(0);
    set('subLevel', 100);
    watch();
    expect(run(1)).toBe(0);
    set('lfo1Rate', 2000);
    watch();
    expect(run(10)).toBeGreaterThan(0);
  });

  it("move with the notes of the plugin's track, and stop when the host ends them all", () => {
    app.trackPlayed(60, true);
    app.trackPlayed(64, true);
    app.trackPlayed(60, false);
    expect(run(2)).toBeGreaterThan(50);
    expect(moving.at(-1)).toBe(true);
    app.trackPlayed(null, false);
    run(30);
    expect(page.next).toBeNull();
  });

  it('are still until a note sounds, move while it does, and stop once it has died away', () => {
    expect(run(1)).toBe(0);
    app.noteOn(60);
    expect(run(2)).toBeGreaterThan(50);
    expect(moving.at(-1)).toBe(true);
    app.noteOff(60);
    run(30);
    expect(page.next).toBeNull();
    expect(moving.at(-1)).toBe(false);
  });

  it('stop while the page is out of sight, and go on when it is back', () => {
    app.noteOn(60);
    run(1);
    page.hide(true);
    expect(run(1)).toBe(0);
    expect(moving.at(-1)).toBe(false);
    app.noteOn(64);
    expect(run(1)).toBe(0);
    page.hide(false);
    expect(run(1)).toBeGreaterThan(20);
    app.noteOff(64);
  });

  it('do not move when less motion is asked for', () => {
    page.calmDown(true);
    app.noteOn(60);
    expect(run(1)).toBe(0);
    expect(moving.at(-1)).toBe(false);
    page.calmDown(false);
    expect(run(1)).toBeGreaterThan(20);
    page.calmDown(true);
    expect(run(1)).toBe(0);
  });
});
