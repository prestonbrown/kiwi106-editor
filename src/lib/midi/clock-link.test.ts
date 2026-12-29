import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ClockState, pageClock } from './clock-link';
import type { MessageListener, Transport } from './transport';

beforeEach(() => vi.useFakeTimers({ toFake: ['performance', 'setInterval', 'clearInterval'] }));
afterEach(() => vi.useRealTimers());

function clocked() {
  const sent: number[] = [];
  let tick: MessageListener = () => {};
  const synth = { send: (b: Uint8Array) => sent.push(...b), onMessage: () => () => {} } as unknown as Transport;
  const shown: ClockState = { bpm: null, running: false, beat: false };
  const ports = { listen: (_: string, l: MessageListener) => ((tick = l), () => {}) };
  const link = pageClock(ports, 'drums', synth, { arpStep: () => 0, onState: (s) => void Object.assign(shown, s), onError: () => {} });
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) {
      vi.advanceTimersByTime(20);
      tick(Uint8Array.of(0xf8), performance.now());
    }
  };
  return { sent, shown, ticks, link };
}

describe('the relay in the page', () => {
  it('shows the tempo while the source ticks, and nothing once it falls silent', () => {
    const { sent, shown, ticks } = clocked();
    ticks(8 * 24);
    expect(sent).toEqual([0xfa, 0xf8]);
    ticks(24);
    expect(shown.bpm).toBeCloseTo(125, 0);
    expect(shown.running).toBe(true);
    // Half a second of silence, and the next look after it.
    vi.advanceTimersByTime(750);
    expect(shown).toEqual({ bpm: null, running: false, beat: false });
  });

  it('turns the beat light on and off with the ticks', () => {
    const { shown, ticks } = clocked();
    ticks(8 * 24);
    expect(shown.beat).toBe(true);
    ticks(12);
    expect(shown.beat).toBe(false);
    ticks(12);
    expect(shown.beat).toBe(true);
  });
});
