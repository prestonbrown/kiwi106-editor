import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DOUBLE_CLICK_MS } from '../confirm.svelte';
import { SlotKeyPresses } from './slotPresses.svelte';

let keys: SlotKeyPresses;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  keys = new SlotKeyPresses();
});
afterEach(() => vi.useRealTimers());
const wait = () => vi.advanceTimersByTime(DOUBLE_CLICK_MS + 1);

it('opens a slot at once when nothing would be lost', () => {
  expect(keys.press(3, 1, false)).toBe('open');
});

it('asks twice before opening over changes that are not stored', () => {
  expect(keys.press(3, 1, true)).toBeNull();
  expect(keys.armed(3)).toBe(true);
  wait();
  expect(keys.press(3, 1, true)).toBe('open');
  expect(keys.armed(3)).toBe(false);
});

it('asks twice before replacing another slot, and takes one press for its own', () => {
  keys.toggleStore();
  expect(keys.press(1, 1, true)).toBe('store');
  keys.toggleStore();
  expect(keys.press(3, 1, false)).toBeNull();
  wait();
  expect([keys.press(3, 1, false), keys.storing]).toEqual(['store', false]);
});

it('starts over after STORE is pressed again', () => {
  keys.toggleStore();
  keys.press(3, 1, false);
  wait();
  keys.toggleStore();
  expect([keys.storing, keys.armed(3)]).toEqual([false, false]);
  keys.toggleStore();
  expect(keys.press(3, 1, false)).toBeNull();
});
