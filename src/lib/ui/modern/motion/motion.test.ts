import { describe, expect, it } from 'vitest';
import { fallen, HELD_LIMIT_S, lfoDepth, lfoHz, lfoLevel, placeOf, Progress, syncedHz, Voices } from './motion';

const env = { a: 0, d: 2000, s: 2048, r: 1000 };

describe('LFO speed', () => {
  it('matches the speeds measured on the synth, and rises without a break between and around them', () => {
    expect(lfoHz(1500)).toBeCloseTo(3.6);
    expect(lfoHz(2500)).toBeCloseTo(6.2);
    expect(lfoHz(3500)).toBeCloseTo(15);
    let before = 0;
    for (let v = 0; v <= 4095; v += 35) {
      const hz = lfoHz(v);
      expect(hz).toBeGreaterThanOrEqual(before);
      if (v > 350) expect(hz / before).toBeLessThan(1.2);
      before = hz;
    }
  });

  it('follows the tempo when synced: a quarter at 120 is 2 Hz, and LFO 2 always takes a dotted quarter', () => {
    expect(syncedHz(1, 7, 120)).toBeCloseTo(2);
    expect(syncedHz(2, 7, 120)).toBeCloseTo(4 / 3);
    expect(syncedHz(1, 0, 120)).toBeNull();
  });

  it('stays within its range in every wave', () => {
    for (let wave = 0; wave < 6; wave++) {
      const levels = Array.from({ length: 400 }, (_, i) => lfoLevel(wave, i / 50));
      expect(Math.max(...levels)).toBeLessThanOrEqual(1);
      expect(Math.min(...levels)).toBeGreaterThanOrEqual(-1);
      expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(1.5);
    }
  });

  it('fades in after the delay', () => {
    expect(lfoDepth(0, 0)).toBe(1);
    expect(lfoDepth(2300, 0.1)).toBe(0);
    expect(lfoDepth(2300, 9)).toBe(1);
  });
});

describe('a note in its envelope', () => {
  it('falls to the sustain level, waits there, then dies away after the key is let go', () => {
    const v = { note: 60, on: 10, off: null as number | null };
    expect(placeOf(env, v, 9)).toBeNull();
    expect(placeOf(env, v, 10.05)!.level).toBeGreaterThan(0.9);
    expect(placeOf(env, v, 60)).toMatchObject({ stage: 'hold' });
    expect(placeOf(env, v, 60)!.level).toBeCloseTo(0.5, 2);
    v.off = 60;
    expect(placeOf(env, v, 60.01)!.level).toBeLessThan(0.5);
    expect(placeOf(env, v, 90)).toBeNull();
  });

  it('releases from the level it had reached, not from sustain', () => {
    const v = { note: 60, on: 0, off: 0.05 };
    expect(placeOf(env, v, 0.051)!.level).toBeGreaterThan(0.9);
  });

  it('falls from 0 to 1, fast first', () => {
    expect(fallen(0)).toBe(0);
    expect(fallen(1)).toBeCloseTo(1);
    expect(fallen(0.3)).toBeGreaterThan(0.5);
  });
});

describe('notes held', () => {
  it('keeps a voice for each key in poly, six at most', () => {
    const v = new Voices();
    for (let n = 0; n < 8; n++) v.press(60 + n, n, 0);
    expect(v.list.map((x) => x.note)).toEqual([62, 63, 64, 65, 66, 67]);
    v.lift(64, 9, 0);
    expect(v.list.find((x) => x.note === 64)!.off).toBe(9);
    v.prune(12, 1, 1);
    expect(v.list).toHaveLength(5);
  });

  it('slurs in legato and starts again in staccato', () => {
    const legato = new Voices();
    legato.press(60, 1, 2);
    legato.press(64, 2, 2);
    expect(legato.list).toEqual([{ note: 64, on: 1, off: null }]);
    legato.lift(64, 3, 2);
    expect(legato.list[0]).toMatchObject({ note: 60, off: null });
    legato.lift(60, 4, 2);
    expect(legato.list[0].off).toBe(4);
    const staccato = new Voices();
    staccato.press(60, 1, 3);
    staccato.press(64, 2, 3);
    expect(staccato.list[0].on).toBe(2);
  });
});

describe('a voice mode changed under held keys', () => {
  it('ends every voice when the last key is let go, and keeps one in a single-voice mode', () => {
    for (const mode of [2, 3, 4, 5]) {
      const v = new Voices();
      [60, 64, 67].forEach((n, i) => v.press(n, i, 0));
      v.lift(60, 3, mode);
      v.lift(64, 4, mode);
      v.lift(67, 5, mode);
      expect(v.list.map((x) => [x.note, x.off])).toEqual([[67, 5]]);
    }
  });
});

describe('a note-off that never comes', () => {
  it('drops the voice once it has sat at its sustain level for the limit, and no sooner', () => {
    const v = new Voices();
    v.press(60, 0, 0);
    v.prune(2 + HELD_LIMIT_S - 0.1, 1, 2);
    expect(v.list).toHaveLength(1);
    v.prune(2 + HELD_LIMIT_S + 0.1, 1, 2);
    expect(v.list).toHaveLength(0);
    // The next key starts the LFO delay afresh.
    v.press(64, 100, 0);
    expect(v.since).toBe(100);
  });
});

describe('a longer time dialed in under a held note', () => {
  const slow = { ...env, a: 4095, d: 4095 };

  it('does not send the note back to a stage it has left', () => {
    const v = { note: 60, on: 0, off: null };
    const progress = new Progress();
    expect(progress.least(env, v, 30)).toBe('attack');
    const least = progress.least(slow, v, 1);
    expect(placeOf(slow, v, 1, least)).toMatchObject({ stage: 'hold', level: env.s / 4095 });
  });

  it('keeps a note in decay out of the attack, and leaves the next note to itself', () => {
    const v = { note: 60, on: 0, off: null };
    const progress = new Progress();
    progress.least(env, v, 0.5);
    expect(placeOf(slow, v, 0.5, progress.least(slow, v, 0.5))).toMatchObject({ stage: 'decay', level: 1 });
    const next = { note: 62, on: 0.5, off: null };
    expect(placeOf(slow, next, 1, progress.least(slow, next, 1))).toMatchObject({ stage: 'attack' });
  });
});
