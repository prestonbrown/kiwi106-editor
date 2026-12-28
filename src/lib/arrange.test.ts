import { describe, expect, it } from 'vitest';
import { arrange } from './arrange';
import { PATCH_COUNT } from './protocol/patch';

/** The patches of eight slots, named by where they were, after a swap or copy among them. */
const after = (mode: 'swap' | 'copy', from: number[], at: number) => {
  const moves = arrange(mode, from, at);
  return Array.from({ length: 8 }, (_, i) => moves.get(i) ?? i).join('');
};

describe('swapping and copying patches', () => {
  it.each([
    ['swap', [1, 2], 5, '05634127'],
    ['swap', [4, 1], 2, '02143567'],
    ['swap', [1, 2, 3], 2, '04123567'],
    ['swap', [2, 3, 4], 1, '02341567'],
    ['copy', [1, 2, 3], 2, '01123567'],
  ] as const)('%s %j to slot %i', (mode, from, at, result) => expect(after(mode, [...from], at)).toBe(result));

  it('keeps the block inside the memory, and loses no patch', () => {
    const moves = arrange('swap', [0, 1, 2], PATCH_COUNT - 1);
    expect([...moves.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 509, 510, 511]);
    expect([...moves.values()].sort((a, b) => a - b)).toEqual([0, 1, 2, 509, 510, 511]);
    expect(moves.get(511)).toBe(2);
  });
});
