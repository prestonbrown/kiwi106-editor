import { describe, expect, it } from 'vitest';
import { clockByteToBpm } from './global';

describe('clockByteToBpm', () => {
  // Read from the MIDI clock of a Kiwi-106, firmware 2.04.
  it.each([
    [1, 6.0], [20, 25.0], [40, 45.0], [60, 65.0], [100, 104.7], [125, 129.8], [150, 154.4], [175, 179.2], [200, 204.5],
    [210, 214.6], [215, 219.5], [220, 229.8], [230, 248.8], [240, 269.4], [250, 289.4], [255, 298.2],
  ])('byte %i runs at %f BPM', (byte, bpm) => {
    expect(Math.abs(clockByteToBpm(byte) - bpm) / bpm).toBeLessThan(0.01);
  });
});
