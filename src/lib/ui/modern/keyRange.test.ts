import { describe, expect, it } from 'vitest';
import { keyRange } from './keyRange';

describe('visible keys', () => {
  it('shows all 61 keys when they fit, with nowhere to move', () => {
    expect(keyRange(36 * 24, 24, 3)).toEqual({ lowNote: 36, keys: 61, below: 0, above: 0 });
  });

  it('drops an octave as soon as the keys would be too narrow', () => {
    expect(keyRange(36 * 24 - 1, 24, 0)).toEqual({ lowNote: 36, keys: 49, below: 0, above: 1 });
  });

  it('moves by octaves and stops at the highest key', () => {
    expect(keyRange(15 * 44, 44, 1)).toEqual({ lowNote: 48, keys: 25, below: 1, above: 2 });
    const top = keyRange(15 * 44, 44, 9);
    expect(top.above).toBe(0);
    expect(top.lowNote + top.keys - 1).toBe(96);
  });

  it('always keeps one octave', () => {
    expect(keyRange(0, 44, 0).keys).toBe(13);
  });
});
