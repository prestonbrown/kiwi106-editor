import { beforeEach, describe, expect, it } from 'vitest';
import { HeldKeys, releaseOutside } from './heldKeys.svelte';

let sent: string[];
let held: HeldKeys;
/** Notes the synth is left holding, from the messages alone. */
const sounding = () => {
  const on = new Set<string>();
  for (const m of sent) m[0] === '+' ? on.add(m.slice(1)) : on.delete(m.slice(1));
  return [...on].map(Number);
};

beforeEach(() => {
  sent = [];
  held = new HeldKeys((n) => sent.push(`+${n}`), (n) => sent.push(`-${n}`));
});

describe('held keys', () => {
  it('lifting one finger of a chord leaves the others sounding', () => {
    held.press(1, 60);
    held.press(2, 64);
    held.press(3, 67);
    held.lift(2);
    expect(sounding()).toEqual([60, 67]);
  });

  it('a slide lets go of one key before pressing the next', () => {
    held.press(1, 60);
    held.slide(1, null);
    held.slide(1, 62);
    expect(sent).toEqual(['+60', '-60', '+62']);
  });

  it('a pointer that was not pressed on a key plays nothing', () => {
    held.slide(1, 60);
    held.press(2, 64);
    held.lift(2);
    held.slide(2, 65);
    expect(sent).toEqual(['+64', '-64']);
  });

  it('two fingers on one key sound it once, until both are off', () => {
    held.press(1, 60);
    held.press(2, 60);
    held.lift(1);
    expect(sent).toEqual(['+60']);
    held.lift(2);
    expect(sent).toEqual(['+60', '-60']);
  });
});

describe('letting go', () => {
  const page = () => ({ window: new EventTarget(), document: new EventTarget() });
  const pointer = (type: string, pointerId: number) => Object.assign(new Event(type), { pointerId });

  it.each(['pointerup', 'pointercancel'])('%s ends that finger only', (type) => {
    const at = page();
    releaseOutside(held, at);
    held.press(1, 60);
    held.press(2, 64);
    at.window.dispatchEvent(pointer(type, 1));
    expect(sounding()).toEqual([64]);
  });

  it.each([['window', 'blur'], ['window', 'pagehide'], ['document', 'visibilitychange']] as const)('%s %s ends every key', (target, type) => {
    const at = page();
    releaseOutside(held, at);
    held.press(1, 60);
    held.press(2, 64);
    at[target].dispatchEvent(new Event(type));
    expect(sounding()).toEqual([]);
  });

  it('taking the keyboard off the page ends every key', () => {
    const leave = releaseOutside(held, page());
    held.press(1, 60);
    held.press(2, 64);
    leave();
    expect(sounding()).toEqual([]);
  });
});
