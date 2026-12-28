import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLOBAL_PARAM_BY_ID } from '../protocol/global';
import { PATCH_PARAM_BY_ID, setParam } from '../protocol/patch';
import { buildMessage, Cmd, parseMessage } from '../protocol/sysex';
import { SimTransport, type TimedMessage, VirtualKiwi } from './simulator';

/** A step as its 13 bytes: six notes, the tie byte (voice 1 is bit 5), six levels. */
function step(voices: { note: number; level?: number; tie?: boolean }[] = []): number[] {
  const out = Array(13).fill(0);
  voices.forEach((v, i) => {
    out[i] = v.note;
    out[7 + i] = v.level ?? 100;
    if (v.tie) out[6] |= 32 >> i;
  });
  return out;
}

const REST = { note: 0, tie: true, level: 0 };

const send = (kiwi: VirtualKiwi, cmd: number, data: number[]) => kiwi.handle(buildMessage(0, cmd, data));
const patch = (kiwi: VirtualKiwi, id: string, v: number) => setParam(kiwi.editBuffer, PATCH_PARAM_BY_ID.get(id)!, v);
const global = (kiwi: VirtualKiwi, id: string, v: number) => setParam(kiwi.globals, GLOBAL_PARAM_BY_ID.get(id)!, v);

/** A synth about to play these steps at 120 BPM in 1/16 notes: 0.125 s a step. */
function synth(steps: number[][]): VirtualKiwi {
  const kiwi = new VirtualKiwi();
  steps.forEach((s, i) => send(kiwi, Cmd.SequenceStep, [i, ...s]));
  kiwi.sequenceEdit[0x14] = steps.length - 1;
  patch(kiwi, 'patchTempo', 115);
  patch(kiwi, 'seqClockDivide', 6);
  patch(kiwi, 'seqEnable', 1);
  return kiwi;
}

const seen = (messages: TimedMessage[]) => messages.map((m) => [Math.round(m.at * 10000) / 10000, ...m]);

/** Ticks every 5 ms, as the transport does, from `from` to just short of `to`. */
function run(kiwi: VirtualKiwi, from: number, to: number) {
  const out: TimedMessage[] = [];
  for (let t = from; t < to - 0.001; t += 0.005) out.push(...kiwi.tick(t));
  return seen(out);
}

const onTimes = (events: number[][]) => events.filter((e) => e[1] === 0x90).map((e) => e[0]);
const sounding = (kiwi: VirtualKiwi) => kiwi.render(64, 48000, 1).some((s) => Math.abs(s) > 0.01);

describe('sequence step commands', () => {
  it('replaces one step of the edit buffer and reads it back', () => {
    const kiwi = new VirtualKiwi();
    const data = step([{ note: 60, level: 90 }, { note: 67, level: 80, tie: true }]);
    expect(send(kiwi, Cmd.SequenceStep, [2, ...data])).toEqual([]);
    expect([...kiwi.sequenceEdit.subarray(0x2f + 26, 0x2f + 39)]).toEqual(data);
    expect(kiwi.sequenceEdit.filter((b) => b !== 0)).toHaveLength(5);
    const reply = parseMessage(send(kiwi, Cmd.RequestSequenceStep, [2])[0])!;
    expect(reply.cmd).toBe(Cmd.SequenceStep);
    expect([...reply.data]).toEqual([2, ...data]);
  });

});

describe('sequence playback', () => {
  it('sends notes on the sequencer channel, holding ties and resting', () => {
    const kiwi = synth([
      step([{ note: 60, level: 90 }]),
      step([{ note: 60, tie: true }]),
      step([REST]),
      step([{ note: 64, level: 70 }]),
      step([{ note: 67, tie: true }]),
    ]);
    global(kiwi, 'seqChannelOut', 2);
    expect(run(kiwi, 10, 10.75)).toEqual([
      [10, 0x92, 60, 90],
      [10.25, 0x82, 60, 0],
      [10.375, 0x92, 64, 70],
      [10.625, 0x82, 64, 0],
      [10.625, 0x92, 60, 90],
    ]);
  });

  it('swings, with the first step of each pair longer', () => {
    const kiwi = synth([step([{ note: 60 }])]);
    patch(kiwi, 'seqClockDivide', 4); // 16 and 8 ticks of 1/48 s
    expect(onTimes(run(kiwi, 0, 1.01))).toEqual([0, 0.3333, 0.5, 0.8333, 1]);
  });

  it('is silent while off, or on an external clock', () => {
    const kiwi = synth([step([{ note: 60 }])]);
    patch(kiwi, 'seqEnable', 0);
    expect(run(kiwi, 0, 1)).toEqual([]);
    patch(kiwi, 'seqEnable', 1);
    global(kiwi, 'clockSource', 1);
    expect(run(kiwi, 1, 2)).toEqual([]);
  });

  it('releases on stop and starts again from step 1', () => {
    const kiwi = synth([step([{ note: 60 }]), step([{ note: 62 }])]);
    patch(kiwi, 'dcoSaw', 1);
    run(kiwi, 0, 0.13);
    patch(kiwi, 'seqEnable', 0);
    expect(seen(kiwi.tick(0.2))).toEqual([[0.2, 0x80, 62, 0]]);
    expect(sounding(kiwi)).toBe(false);
    patch(kiwi, 'seqEnable', 1);
    expect(seen(kiwi.tick(3))).toEqual([[3, 0x90, 60, 100]]);
  });

});

describe('SimTransport sequencer', () => {
  afterEach(() => void vi.useRealTimers());

  const connect = (kiwi: VirtualKiwi) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'performance'] });
    const transport = new SimTransport(kiwi);
    const heard: [number, number][] = [];
    transport.onMessage((bytes, at) => heard.push([bytes[0], at]));
    return { transport, heard };
  };

  it('runs no timer until a message turns the sequencer on, then stamps each note with its due time', () => {
    const kiwi = synth([step([{ note: 60 }])]);
    patch(kiwi, 'seqEnable', 0);
    const { transport, heard } = connect(kiwi);
    expect(vi.getTimerCount()).toBe(0);
    const on = kiwi.editBuffer.slice();
    setParam(on, PATCH_PARAM_BY_ID.get('seqEnable')!, 1);
    transport.send(buildMessage(0, Cmd.PatchEditBuffer, [0, 0, ...on]));
    vi.advanceTimersByTime(140);
    expect(heard.map((h) => h[0])).toEqual([0x90, 0x80, 0x90]);
    expect(heard[2][1] - heard[0][1]).toBeCloseTo(125, 6);

    const off = on.slice();
    setParam(off, PATCH_PARAM_BY_ID.get('seqEnable')!, 0);
    transport.send(buildMessage(0, Cmd.PatchEditBuffer, [0, 0, ...off]));
    vi.advanceTimersByTime(20);
    expect(heard.at(-1)![0]).toBe(0x80);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the notes and stops when closed', () => {
    const kiwi = synth([step([{ note: 60 }])]);
    patch(kiwi, 'dcoSaw', 1);
    const { transport, heard } = connect(kiwi);
    vi.advanceTimersByTime(20);
    transport.close();
    expect(heard.map((h) => h[0])).toEqual([0x90, 0x80]);
    expect(sounding(kiwi)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
