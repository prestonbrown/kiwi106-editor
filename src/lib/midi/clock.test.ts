import { beforeEach, describe, expect, it } from 'vitest';
import { ClockRelay } from './clock';

const TICK_MS = 21;
let sent: number[];
let relay: ClockRelay;
let now: number;

beforeEach(() => {
  sent = [];
  now = 1000;
  relay = new ClockRelay((b) => sent.push(...b));
});

function ticks(n: number, ms = TICK_MS) {
  for (let i = 0; i < n; i++) relay.handle([0xf8], (now += ms));
}
const kick = (afterTick: number) => relay.handle([0x99, 36, 80], now + afterTick);

describe('ClockRelay', () => {
  it('starts on the tick just before a kick', () => {
    ticks(5);
    expect(sent).toEqual([]);
    kick(7);
    expect(sent).toEqual([0xfa, 0xf8]);
    ticks(2);
    expect(sent).toEqual([0xfa, 0xf8, 0xf8, 0xf8]);
  });

  it('starts on the coming tick when the kick runs ahead of it', () => {
    ticks(5);
    kick(18);
    expect(sent).toEqual([]);
    ticks(1);
    expect(sent).toEqual([0xfa, 0xf8]);
  });

  it('starts over on the tick after a Start', () => {
    ticks(5);
    kick(2);
    ticks(10);
    relay.handle([0xfa], now + 5);
    sent = [];
    ticks(2);
    expect(sent).toEqual([0xfa, 0xf8, 0xf8]);
    expect(relay.count).toBe(1);
  });

  it('passes on nothing but clock and transport', () => {
    ticks(3);
    kick(2);
    sent = [];
    relay.handle([0x99, 38, 100], now);
    relay.handle([0x99, 36, 0], now);
    relay.handle([0xf0, 0x7e, 0xf7], now);
    relay.handle([0xfe], now);
    expect(sent).toEqual([]);
    relay.handle([0xfc], now);
    expect(sent).toEqual([0xfc]);
  });

  it('starts anyway when no kick ever comes', () => {
    ticks(191);
    expect(sent).toEqual([]);
    ticks(1);
    expect(sent).toEqual([0xfa, 0xf8]);
  });

  it('lines up again after the clock drops out', () => {
    ticks(5);
    kick(2);
    now += 2000;
    sent = [];
    ticks(3);
    expect(sent).toEqual([]);
    kick(2);
    expect(sent).toEqual([0xfa, 0xf8]);
  });

  it('reads the tempo and follows a change within two beats', () => {
    ticks(24);
    expect(relay.bpm).toBeNull();
    ticks(48, 60000 / 24 / 119);
    expect(relay.bpm).toBeCloseTo(119, 1);
    ticks(49, 60000 / 24 / 134);
    expect(relay.bpm).toBeCloseTo(134, 1);
  });

  // An arpeggiator that steps on every sixth tick it is sent, starting from whatever count it happens to hold.
  function arpeggiate(startCount: number, sourceTicks: number, lose = -1) {
    let heard = startCount;
    const landed: number[] = [];
    for (let i = 0; i < sourceTicks; i++) {
      sent = [];
      ticks(1);
      if (i === lose || !sent.includes(0xf8)) continue;
      if (++heard % 6 === 0) {
        landed.push(relay.count % 6);
        relay.arpNote(now + 5, 6);
      }
    }
    return landed;
  }

  it.each([0, 1, 2, 3, 4, 5])('brings an arpeggio that starts %i ticks out onto the beat', (startCount) => {
    ticks(5);
    kick(2);
    const landed = arpeggiate(startCount, 72);
    expect(landed.slice(3).every((p) => p === 0)).toBe(true);
    expect(landed.length).toBeGreaterThan(8);
  });

  it('recovers when the synth misses a tick', () => {
    ticks(5);
    kick(2);
    const landed = arpeggiate(0, 120, 60);
    expect(landed.slice(-5)).toEqual([0, 0, 0, 0, 0]);
  });

  it('leaves the clock alone for notes that agree on nothing', () => {
    ticks(5);
    kick(2);
    for (let i = 0; i < 12; i++) {
      sent = [];
      ticks(1);
      expect(sent).toEqual([0xf8]);
      relay.arpNote(now + 5, 6);
    }
  });
});
