import { describe, expect, it } from 'vitest';
import { guardClose } from './close';
import type { Backend } from './midi/native';

describe('the desktop close guard', () => {
  const setup = async (safe: boolean) => {
    const calls: [string, Record<string, unknown>?][] = [];
    let ask = () => {};
    const backend: Backend = {
      invoke: async <T>(command: string, args?: Record<string, unknown>) => void calls.push([command, args]) as T,
      channel: <T>(receive: (value: T) => void) => (ask = () => receive(null as T)),
    };
    const held = await guardClose(backend, async () => safe);
    return { calls, held, ask: () => (ask(), new Promise((r) => setTimeout(r))) };
  };

  it('tells the desktop side what is at stake', async () => {
    const t = await setup(true);
    t.held(true);
    t.held(false);
    expect(t.calls.map(([c, a]) => [c, a?.held])).toEqual([['close_watch', undefined], ['close_hold', true], ['close_hold', false]]);
  });

  it('asks to stay open only while something would be lost', async () => {
    const safe = await setup(true);
    await safe.ask();
    expect(safe.calls.map(([c]) => c)).not.toContain('close_keep_open');
    const unsafe = await setup(false);
    await unsafe.ask();
    expect(unsafe.calls.map(([c]) => c)).toContain('close_keep_open');
  });
});
