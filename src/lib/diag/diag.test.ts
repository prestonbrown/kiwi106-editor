import { describe, expect, it } from 'vitest';
import { levelDb, nearestNote, pitchHz, triggerIndex } from './signal';
import { VirtualKiwi } from '../midi/simulator';
import { findVoiceOne, judge, type Reading, TEST_NOTE, testVoices } from './voices';

const SR = 48000;
const wave = (n: number, f: (t: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i / SR));
const saw = (hz: number) => (t: number) => 2 * ((t * hz) % 1) - 1;

describe('signal', () => {
  it.each([55, 110, 248, 992])('finds the pitch of a %d Hz saw within 3 cents', (hz) => {
    expect(Math.abs(1200 * Math.log2(pitchHz(wave(8192, saw(hz)), SR)! / hz))).toBeLessThan(3);
  });

  it('finds the fundamental when an overtone is louder', () => {
    const x = wave(8192, (t) => 0.4 * Math.sin(2 * Math.PI * 200 * t) + Math.sin(2 * Math.PI * 400 * t));
    expect(pitchHz(x, SR)).toBeCloseTo(200, 0);
  });

  it('gives noise no pitch', () => {
    let seed = 1;
    const x = wave(8192, () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1);
    expect(pitchHz(x, SR)).toBeNull();
  });

  it('measures level without counting a DC offset', () => {
    expect(levelDb(wave(4800, (t) => 0.5 + 0.1 * Math.sin(2 * Math.PI * 100 * t)))).toBeCloseTo(-23.0, 1);
  });

  it('triggers on the rising edge, not on ripple around zero', () => {
    const x = wave(2000, (t) => Math.sin(2 * Math.PI * 100 * t - 2) + 0.05 * Math.sin(2 * Math.PI * 9000 * t));
    const at = triggerIndex(x, 1000);
    expect(at / SR).toBeCloseTo(2 / (2 * Math.PI * 100), 3);
  });

  it('names the nearest note', () => {
    const n = nearestNote(248);
    expect(n.name).toBe('B3');
    expect(n.cents).toBeCloseTo(7.4, 1);
  });
});

describe('judge', () => {
  const r = (db: number, hz: number | null = null): Reading => ({ db, hz });
  // Voice 1 is silent and voice 5's filter is out of tune.
  const waves = [-53.1, -25.5, -25.9, -25.9, -25.8, -26.0].map((db) => r(db, 217));
  const filters = [r(-56.9), r(-24, 847.6), r(-23.8, 881.7), r(-25.1, 935.5), r(-22.8, 703.5), r(-25.6, 968.4)];

  it('finds the dead voice and the filter that is out of tune', () => {
    const v = judge(waves, filters, -56)!;
    expect(v[0].fault).toBe('dead');
    expect(v[0].filterCents).toBeNull();
    expect(v[4].fault).toBe('filter-off');
    expect(v[4].filterCents).toBeCloseTo(-391, 0);
    expect(v[2].fault).toBeNull();
  });

  it('tells a missing waveform from a dead voice', () => {
    const f = filters.map((x, i) => (i === 0 ? r(-24, 880) : x));
    expect(judge(waves, f, -56)![0].fault).toBe('no-wave');
  });

  it('flags a voice whose filter will not whistle', () => {
    const w = waves.map(() => r(-26, 217));
    expect(judge(w, filters, -56)![0].fault).toBe('no-whistle');
  });

  it('flags a quiet voice', () => {
    const w = waves.map((_, i) => r(i === 3 ? -31 : -26, 217));
    expect(judge(w, filters.map(() => r(-24, 880)), -56)!.map((v) => v.fault)).toEqual([null, null, null, 'quiet', null, null]);
  });

  it('still finds the dead ones when three voices are gone', () => {
    const w = [r(-54), r(-54), r(-54), r(-26), r(-26), r(-26)];
    const f = [r(-55), r(-55), r(-55), r(-24, 880), r(-24, 880), r(-24, 880)];
    expect(judge(w, f, -56)!.map((v) => v.fault)).toEqual(['dead', 'dead', 'dead', null, null, null]);
  });

  it('gives no verdict when nothing is heard', () => {
    const quiet = Array.from({ length: 6 }, () => r(-55));
    expect(judge(quiet, quiet, -56)).toBeNull();
  });
});

describe('voice numbering', () => {
  /** Runs the whole test on the virtual synth, starting its voice count at `next`. */
  function run(next: number, faults: Partial<VirtualKiwi['faults']>) {
    const kiwi = new VirtualKiwi();
    kiwi.nextVoice = next;
    Object.assign(kiwi.faults, faults);
    const listen = (): Reading => {
      const x = kiwi.render(9600, SR, 5);
      return { db: levelDb(x), hz: pitchHz(x, SR) };
    };
    return testVoices({
      background: listen,
      load: async (patch) => void (kiwi.editBuffer = patch.slice()),
      play: async () => {
        kiwi.playNote(TEST_NOTE, true);
        const r = listen();
        kiwi.playNote(TEST_NOTE, false);
        return r;
      },
      progress: () => {},
    });
  }
  const spread = [40, -68, 0, 103, -391, 162];

  it.each([0, 1, 2, 3, 4, 5])('numbers a dead voice 1 correctly when the count starts at %d', async (next) => {
    const r = (await run(next, { dead: [0], filterCents: spread }))!;
    expect(r.numbered).toBe(true);
    expect(r.voices.map((v) => v.fault === 'dead')).toEqual([true, false, false, false, false, false]);
    expect(r.voices[4].filterCents).toBeCloseTo(-391, -1);
  });

  it.each([0, 2, 5])('finds a dead voice 4 by voice 1 whistling alone, from %d', async (next) => {
    const r = (await run(next, { dead: [3], filterCents: spread }))!;
    expect(r.numbered).toBe(true);
    expect(r.voices.findIndex((v) => v.fault === 'dead')).toBe(3);
  });

  it('gives no numbers when the voices are too alike to tell apart', async () => {
    const r = (await run(2, { dead: [3] }))!;
    expect(r.numbered).toBe(false);
    expect(r.voices.filter((v) => v.fault === 'dead')).toHaveLength(1);
  });

  it('gives no numbers when voice 1 is one of two dead ones', async () => {
    expect((await run(1, { dead: [0, 3], filterCents: spread }))!.numbered).toBe(false);
  });

  it('will not match voice 1 to a filter that is not the same', () => {
    const r = (hz: number): Reading => ({ db: -24, hz });
    expect(findVoiceOne([880, 935, 703, 968, 848, 1010].map(r), r(905), -56)).toBeNull();
  });
});
