// Where patches go when several are swapped or copied at once. Slots are numbered from 0.

import { PATCH_COUNT } from './protocol/patch';

export type Arrange = 'swap' | 'copy';

/** `count` slots in a row from `at`, moved back as far as it takes to fit in the memory. */
export function block(count: number, at: number): number[] {
  const first = Math.max(0, Math.min(at, PATCH_COUNT - count));
  return Array.from({ length: count }, (_, i) => first + i);
}

/**
 * For each slot that changes, the slot whose patch it gets. The patches of `from`, in slot order, go to
 * the slots from `at`. A swap moves the patches that were there, in slot order, to the slots left free,
 * so that every patch is still somewhere.
 */
export function arrange(mode: Arrange, from: Iterable<number>, at: number): Map<number, number> {
  const sources = [...new Set(from)].sort((a, b) => a - b);
  const targets = block(sources.length, at);
  const out = new Map(targets.map((target, i) => [target, sources[i]]));
  if (mode === 'swap') {
    const displaced = targets.filter((t) => !sources.includes(t));
    sources.filter((s) => !targets.includes(s)).forEach((freed, i) => out.set(freed, displaced[i]));
  }
  for (const [target, source] of out) if (target === source) out.delete(target);
  return out;
}
