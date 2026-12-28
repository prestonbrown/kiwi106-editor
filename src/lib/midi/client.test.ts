import { describe, expect, it } from 'vitest';
import { getParam, getPatchName, newPatch, PATCH_PARAM_BY_ID, paramMessageData, setParam } from '../protocol/patch';
import { buildMessage, Cmd, parseMessage } from '../protocol/sysex';
import { KiwiClient, TimeoutError } from './client';
import { SimTransport, VirtualKiwi } from './simulator';

function setup() {
  const kiwi = new VirtualKiwi();
  kiwi.deviceId = 5;
  const client = new KiwiClient(new SimTransport(kiwi, 1), { writeGapMs: 0, timeoutMs: 200 });
  return { kiwi, client };
}

describe('KiwiClient against the virtual Kiwi', () => {
  it('finds the device ID from the inquiry reply and uses it afterwards', async () => {
    const { client, kiwi } = setup();
    const r = await client.inquire();
    expect(r.deviceId).toBe(5);
    expect(r.programVersion).toBe('2.07');
    await client.getGlobals();
    expect(parseMessage(kiwi.received.at(-1)!)!.deviceId).toBe(5);
  });

  it('times out when the synth is addressed with the wrong device ID', async () => {
    const { client } = setup();
    client.deviceId = 2;
    await expect(client.getGlobals()).rejects.toBeInstanceOf(TimeoutError);
  });

  it('stores a patch and reads it back', async () => {
    const { client } = setup();
    await client.inquire();
    const p = newPatch('Round trip');
    setParam(p, PATCH_PARAM_BY_ID.get('vcfCutoff')!, 1234);
    await client.storePatch(300, p);
    const back = await client.getPatch(300);
    expect(getPatchName(back)).toBe('Round trip');
    expect(getParam(back, PATCH_PARAM_BY_ID.get('vcfCutoff')!)).toBe(1234);
  });

  it('changes one edit-buffer parameter live', async () => {
    const { client, kiwi } = setup();
    await client.inquire();
    const local = await client.getEditBuffer();
    const reso = PATCH_PARAM_BY_ID.get('vcfResonance')!;
    setParam(local, reso, 2500);
    await client.setPatchParam(paramMessageData(local, reso));
    expect(getParam(kiwi.editBuffer, reso)).toBe(2500);
    expect(await client.getEditBuffer()).toEqual(local);
  });

  it('answers concurrent requests in order', async () => {
    const { client } = setup();
    await client.inquire();
    const names = await Promise.all([3, 1, 2].map((i) => client.getPatch(i).then(getPatchName)));
    expect(names).toEqual(['Patch 4', 'Patch 2', 'Patch 3']);
  });
});

describe('a send that never finishes', () => {
  it('fails after a limit and lets the next request through', async () => {
    const sim = new SimTransport(new VirtualKiwi(), 1);
    const stuck = { name: sim.name, send: sim.send.bind(sim), onMessage: sim.onMessage.bind(sim), close: () => sim.close(), drain: () => new Promise<void>(() => {}) };
    const client = new KiwiClient(stuck, { writeGapMs: 0, drainTimeoutMs: 20 });
    await expect(client.sendPatternEditBuffer(new Uint8Array(29))).rejects.toThrow('did not finish');
    await expect(client.sendEditBuffer(new Uint8Array(128))).rejects.toThrow('did not finish');
    await expect(client.getGlobals()).resolves.toHaveLength(32);
  });
});

describe('replies that are not the one asked for', () => {
  /** Puts `extra` ahead of every reply to `cmd`, or in its place. */
  function setupWith(cmd: number, change: (replies: Uint8Array[]) => Uint8Array[]) {
    const { kiwi, client } = setup();
    client.deviceId = 5;
    const handle = kiwi.handle.bind(kiwi);
    kiwi.handle = (b) => (b[7] === cmd ? change(handle(b)) : handle(b));
    return { kiwi, client };
  }
  const other = (cmd: number, data: number[]) => buildMessage(5, cmd, data);

  it.each([
    ['patch', Cmd.RequestPatch, other(Cmd.Patch, [1, 4, ...new Uint8Array(128)]), (c: KiwiClient) => c.getPatch(4), (k: VirtualKiwi) => k.patches[4]],
    ['pattern', Cmd.RequestPattern, other(Cmd.Pattern, [5, ...new Uint8Array(29)]), (c: KiwiClient) => c.getPattern(1), (k: VirtualKiwi) => k.patterns[1]],
    ['sequence', Cmd.RequestSequence, other(Cmd.Sequence, [5, ...new Uint8Array(1659)]), (c: KiwiClient) => c.getSequence(1), (k: VirtualKiwi) => k.sequences[1]],
  ])('passes over a stored %s for another slot', async (_, cmd, foreign, get, want) => {
    const { kiwi, client } = setupWith(cmd, (replies) => [foreign, ...replies]);
    expect([...(await get(client))]).toEqual([...want(kiwi)]);
  });

  const cut = (r: Uint8Array) => Uint8Array.of(...r.subarray(0, 40), ...r.subarray(60));

  it.each([
    ['stored patch', Cmd.RequestPatch, (c: KiwiClient) => c.getPatch(4)],
    ['edit buffer', Cmd.RequestPatchEditBuffer, (c: KiwiClient) => c.getEditBuffer()],
  ])('asks again for a %s that arrived short, then gives up', async (_, cmd, get) => {
    let left = 1;
    const { client } = setupWith(cmd, (replies) => (left-- > 0 ? replies.map(cut) : replies));
    expect(await get(client)).toHaveLength(128);
    left = 100;
    await expect(get(client)).rejects.toThrow('damaged');
  });
});
