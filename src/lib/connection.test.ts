import { describe, expect, test } from 'vitest';
import { accessFailure, lacksMidi, type LinkFacts, linkLights, PROBLEMS, TRAFFIC_MS } from './connection';

const facts: LinkFacts = { access: 'ready', status: 'connected', demo: false, lastIn: -Infinity, lastOut: -Infinity, now: 10_000 };
const states = (over: Partial<LinkFacts>) => Object.fromEntries(linkLights({ ...facts, ...over }).map((l) => [l.id, l.state]));

describe('connection lights', () => {
  test('show which link is broken', () => {
    expect(states({ access: 'unasked', status: 'idle' })).toMatchObject({ midi: 'off', synth: 'off' });
    expect(states({ access: 'refused', status: 'error' })).toMatchObject({ midi: 'bad', synth: 'off' });
    expect(states({ access: 'unavailable', status: 'idle' })).toMatchObject({ midi: 'bad', synth: 'off' });
    expect(states({ status: 'searching' })).toMatchObject({ midi: 'ok', synth: 'wait' });
    expect(states({ status: 'error' })).toMatchObject({ midi: 'ok', synth: 'bad' });
    expect(states({})).toMatchObject({ midi: 'ok', synth: 'ok' });
  });

  test('the demo synth uses no MIDI port', () => {
    expect(states({ demo: true, access: 'unavailable' })).toMatchObject({ midi: 'off', synth: 'ok' });
  });

  test('traffic lights go out shortly after the last message, each on its own', () => {
    expect(states({ lastIn: facts.now - TRAFFIC_MS + 1 })).toMatchObject({ in: 'ok', out: 'off' });
    expect(states({ lastOut: facts.now })).toMatchObject({ in: 'off', out: 'ok' });
    expect(states({ lastIn: facts.now - TRAFFIC_MS, lastOut: facts.now - TRAFFIC_MS })).toMatchObject({ in: 'off', out: 'off' });
  });
});

describe('a browser that cannot reach MIDI', () => {
  test('is told apart from the desktop app', () => {
    expect(lacksMidi({}, {})).toBe(true);
    expect(lacksMidi({}, { requestMIDIAccess() {} })).toBe(false);
    expect(lacksMidi({ isTauri: true }, {})).toBe(false);
  });

  test('gets a message for its cause', () => {
    const named = (name: string) => Object.assign(new Error('raw'), { name });
    expect(accessFailure(named('Error'), true)).toEqual({ access: 'unavailable', message: PROBLEMS.unavailable });
    expect(accessFailure(named('SecurityError'), false)).toEqual({ access: 'refused', message: PROBLEMS.refused });
    expect(accessFailure(named('NotAllowedError'), false)).toEqual({ access: 'refused', message: PROBLEMS.refused });
    expect(accessFailure(named('InvalidStateError'), false)).toEqual({ access: 'unavailable', message: 'raw' });
  });
});
