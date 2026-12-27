import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Confirm } from './confirm.svelte';

describe('a two-press confirmation', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const first = {};
  const second = {};

  it('confirms the second press about the same thing, but not a double-click', () => {
    const c = new Confirm();
    expect(c.press(first)).toBe(false);
    expect(c.armed(first)).toBe(true);
    expect(c.press(first)).toBe(false);
    expect(c.armed(first)).toBe(true);
    vi.advanceTimersByTime(500);
    expect(c.press(first)).toBe(true);
    expect(c.armed(first)).toBe(false);
  });

  it('does not carry over to something newer', () => {
    const c = new Confirm();
    c.press(first);
    expect(c.armed(second)).toBe(false);
    expect(c.press(second)).toBe(false);
  });

  it('disarms when told to, and after a few seconds', () => {
    const c = new Confirm();
    c.press(first);
    c.disarm();
    expect(c.press(first)).toBe(false);
    vi.advanceTimersByTime(4000);
    expect(c.armed(first)).toBe(false);
    expect(c.press(first)).toBe(false);
  });
});
