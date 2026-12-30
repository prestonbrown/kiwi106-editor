import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ClockOptions, pageClock } from './midi/clock-link';
import type { MidiPorts, PortInfo } from './midi/ports';
import { SimTransport, VirtualKiwi } from './midi/simulator';
import type { MessageListener, Transport } from './midi/transport';
import { getPatchName, PATCH_PARAM_BY_ID } from './protocol/patch';

const fake = vi.hoisted(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
  });
  return { stored, ports: null as MidiPorts | null };
});

vi.mock('./midi/ports', async (actual) => ({ ...(await actual()), openMidiPorts: async () => fake.ports }));

interface Listened {
  id: string;
  stopped: boolean;
  onError: (e: Error) => void;
}

/** A computer with a Kiwi and a drum machine, whose ports can be moved and unplugged. */
class FakePorts implements MidiPorts {
  inputs: PortInfo[] = [{ id: '24:0', name: 'Interface' }, { id: '28:0', name: 'Drums' }];
  outputs: PortInfo[] = [{ id: '24:0', name: 'Interface' }];
  listened: Listened[] = [];
  opened: { transport: Transport; onError: (e: Error) => void; closed: boolean }[] = [];
  readonly kiwi = new VirtualKiwi();
  /** The browser's ports still send after close; the desktop app's do not. */
  sendsAfterClose = false;
  private changed = () => {};

  async list() {
    return { inputs: [...this.inputs], outputs: [...this.outputs] };
  }

  onChange(listener: () => void) {
    this.changed = listener;
    return () => {};
  }

  async open(inputId: string, outputId: string, onError: (e: Error) => void): Promise<Transport> {
    if (!this.inputs.some((p) => p.id === inputId) || !this.outputs.some((p) => p.id === outputId)) {
      throw new Error('That MIDI port is gone');
    }
    const sim = new SimTransport(this.kiwi, 1);
    const transport: Transport = {
      name: sim.name,
      send: (b) => void ((opened.closed && !this.sendsAfterClose) || sim.send(b)),
      async drain() {
        await new Promise((r) => setTimeout(r, 2));
        if (opened.closed) throw new Error('The MIDI port is closed');
      },
      onMessage: (l) => sim.onMessage(l),
      close: () => {
        opened.closed = true;
        sim.close();
      },
    };
    const opened = { transport, onError, closed: false };
    this.opened.push(opened);
    return transport;
  }

  listen(id: string, _: MessageListener, onError: (e: Error) => void) {
    const l = { id, stopped: false, onError };
    this.listened.push(l);
    return () => void (l.stopped = true);
  }

  /** The arpeggio step each running clock was last told of. */
  steps: number[] = [];

  relayClock(id: string, synth: Transport, options: ClockOptions) {
    const link = pageClock(this, id, synth, options);
    const refresh = () => void this.steps.push(options.arpStep());
    return { ...link, refresh };
  }

  async change(edit: () => void = () => {}) {
    edit();
    this.changed();
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function connected(edit: (ports: FakePorts) => void = () => {}, stored: Record<string, string> = {}) {
  vi.resetModules();
  fake.stored.clear();
  for (const [k, v] of Object.entries(stored)) fake.stored.set(k, v);
  const ports = new FakePorts();
  edit(ports);
  fake.ports = ports;
  const { app } = await import('./state.svelte');
  // The class the app tests against, which each reset loads anew.
  const { PortGoneError } = await import('./midi/transport');
  await app.connect();
  expect(app.status).toBe('connected');
  return { app, ports, PortGoneError };
}

afterEach(() => vi.restoreAllMocks());

describe('a port that goes while connected', () => {
  it('drops the connection and says so', async () => {
    const { app, ports, PortGoneError } = await connected();
    ports.opened.at(-1)!.onError(new PortGoneError());
    expect(app.status).toBe('error');
    expect(app.client).toBeNull();
    expect(app.error).toBe(new PortGoneError().message);
  });

  it('stays connected through any other send error', async () => {
    const { app, ports } = await connected();
    ports.opened.at(-1)!.onError(new Error('busy'));
    expect([app.status, app.error]).toEqual(['connected', 'busy']);
  });

  it('listens to the clock source again when it returns', async () => {
    const { app, ports, PortGoneError } = await connected();
    app.setClockFrom('Drums');
    const first = ports.listened.at(-1)!;
    const drums = ports.inputs[1];
    first.onError(new PortGoneError());
    await ports.change(() => ports.inputs.splice(1));
    expect(ports.listened).toHaveLength(1);
    await ports.change(() => ports.inputs.push({ ...drums, id: '32:0' }));
    expect(ports.listened.at(-1)).toMatchObject({ id: '32:0', stopped: false });
    expect(ports.listened).toHaveLength(2);
    await ports.change();
    expect(ports.listened).toHaveLength(2);
    expect(app.status).toBe('connected');
  });

  it('listens again when the source is back before anyone looked', async () => {
    const { app, ports, PortGoneError } = await connected();
    app.setClockFrom('Drums');
    ports.listened.at(-1)!.onError(new PortGoneError());
    await ports.change();
    expect(ports.listened).toHaveLength(2);
    expect(app.status).toBe('connected');
  });

  it('leaves the clock alone once another choice was made', async () => {
    const { app, ports, PortGoneError } = await connected();
    app.setClockFrom('Drums');
    ports.listened.at(-1)!.onError(new PortGoneError());
    app.setClockFrom('');
    await ports.change();
    expect(ports.listened).toHaveLength(1);
  });
});

describe('the arpeggio the clock lines up', () => {
  it('follows the patch being edited', async () => {
    const { app, ports } = await connected();
    const { PATCH_PARAM_BY_ID } = await import('./protocol/patch');
    app.setClockFrom('Drums');
    const set = (id: string, value: number) => app.setPatchParam(PATCH_PARAM_BY_ID.get(id)!, value);
    set('arpEnable', 1);
    set('arpClockDivide', 5);
    expect(ports.steps.at(-1)).toBe(8);
    set('arpEnable', 0);
    expect(ports.steps.at(-1)).toBe(0);
  });
});

describe('a chosen port that moved', () => {
  const move = (ports: FakePorts) => {
    ports.inputs[0] = { id: '36:0', name: 'Interface' };
    ports.outputs[0] = { id: '36:0', name: 'Interface' };
  };

  it('is found again by its name, and reconnects', async () => {
    const { app, ports, PortGoneError } = await connected();
    ports.opened.at(-1)!.onError(new PortGoneError());
    move(ports);
    await app.connect();
    expect([app.status, app.inputId, app.outputId]).toEqual(['connected', '36:0', '36:0']);
  });

  it('is found by the saved name after being away a while', async () => {
    const { app, ports } = await connected();
    const [input] = ports.inputs;
    await ports.change(() => {
      ports.inputs.shift();
      ports.outputs.shift();
    });
    expect([app.inputId, app.outputId]).toEqual(['', '']);
    ports.inputs.unshift(input);
    ports.outputs.push(input);
    move(ports);
    await app.connect();
    expect([app.status, app.inputId, app.outputId]).toEqual(['connected', '36:0', '36:0']);
  });

  it('is not mistaken for another device that took its address', async () => {
    const { app, ports } = await connected();
    await ports.change(() => {
      move(ports);
      ports.inputs.push({ id: '24:0', name: 'Keyboard' });
    });
    expect(app.inputId).toBe('36:0');
  });

  it('leaves Any as Any', async () => {
    const { app, ports } = await connected();
    app.inputId = app.outputId = '';
    await ports.change(() => move(ports));
    expect([app.inputId, app.outputId]).toEqual(['', '']);
  });
});

const DRUMS = { id: '28:0', name: 'Drums' };
const noDrums = (ports: FakePorts) => void ports.inputs.splice(1);
const savedDrums = { 'kiwi106.clockFrom': 'Drums' };

describe('a clock source that is not there yet', () => {
  it('is picked up when it appears after the synth connected', async () => {
    const { app, ports } = await connected(noDrums, savedDrums);
    expect(ports.listened).toHaveLength(0);
    await ports.change(() => ports.inputs.push(DRUMS));
    await ports.change();
    expect(ports.listened.map((l) => [l.id, l.stopped])).toEqual([['28:0', false]]);
    expect(app.status).toBe('connected');
  });

  it('is picked up after a reconnect made while it was away', async () => {
    const { app, ports } = await connected();
    app.setClockFrom('Drums');
    await ports.change(() => noDrums(ports));
    await app.connect();
    const before = ports.listened.length;
    await ports.change(() => ports.inputs.push(DRUMS));
    expect(ports.listened).toHaveLength(before + 1);
    expect(ports.listened.at(-1)).toMatchObject({ id: '28:0', stopped: false });
  });

  it('is left alone by the demo', async () => {
    const { app, ports, PortGoneError } = await connected(() => {}, savedDrums);
    ports.listened.at(-1)!.onError(new PortGoneError());
    await ports.change(() => noDrums(ports));
    await app.connectDemo();
    await ports.change(() => ports.inputs.push(DRUMS));
    expect(ports.listened).toHaveLength(1);
    expect(app.demo).toBe(true);
  });
});

describe('a write the reconnect cuts off', () => {
  it.each(['patch', 'global'])('leaves no error behind: %s', async (kind) => {
    const { app } = await connected();
    const { PATCH_PARAM_BY_ID } = await import('./protocol/patch');
    const { GLOBAL_PARAM_BY_ID } = await import('./protocol/global');
    if (kind === 'patch') app.setPatchParam(PATCH_PARAM_BY_ID.get('portamentoRate')!, 500);
    else app.setGlobalParam(GLOBAL_PARAM_BY_ID.get('clockSource')!, 1);
    await app.connect();
    await new Promise((r) => setTimeout(r, 30));
    expect([app.status, app.error]).toEqual(['connected', '']);
  });
});

describe('overlapping searches', () => {
  const stillOpen = (ports: FakePorts) => ports.opened.filter((o) => !o.closed).length;

  it('leave one connection open', async () => {
    const { app, ports } = await connected();
    const first = app.connect();
    const demo = app.connectDemo();
    const last = app.connect();
    await Promise.all([first, demo, last]);
    expect(stillOpen(ports)).toBe(1);
    expect([app.status, app.demo]).toEqual(['connected', false]);
  });

  it.each([0, 1, 3, 8])('let the demo win when it is pressed %i ms into a search', async (ms) => {
    const { app, ports } = await connected();
    const search = app.connect();
    await new Promise((r) => setTimeout(r, ms));
    await app.connectDemo();
    await search;
    await new Promise((r) => setTimeout(r, 30));
    expect([app.status, app.demo, app.transportName]).toEqual(['connected', true, 'Virtual Kiwi-106']);
    // A search that had already won was closed by the demo; one still running closes itself.
    expect(stillOpen(ports)).toBe(0);
  });
});

describe('a chosen port that goes and returns', () => {
  const [interfaceIn] = new FakePorts().inputs;
  const unplug = (ports: FakePorts) => {
    ports.inputs.shift();
    ports.outputs.shift();
  };
  const plug = (ports: FakePorts) => {
    ports.inputs.unshift(interfaceIn);
    ports.outputs.push(interfaceIn);
  };

  it('is chosen again without a port menu being touched', async () => {
    const { app, ports } = await connected();
    await ports.change(() => unplug(ports));
    await ports.change();
    await ports.change(() => plug(ports));
    expect([app.inputId, app.outputId]).toEqual(['24:0', '24:0']);
  });

  it('is chosen again even before it was ever connected to', async () => {
    const { app, ports } = await connected();
    app.inputId = '28:0';
    await ports.change(() => noDrums(ports));
    await ports.change(() => ports.inputs.push(DRUMS));
    expect(app.inputId).toBe('28:0');
  });

  it('does not override a choice made while it was away', async () => {
    const { app, ports } = await connected();
    await ports.change(() => unplug(ports));
    app.inputId = '28:0';
    await ports.change(() => plug(ports));
    await ports.change();
    expect(app.inputId).toBe('28:0');
  });
});

const until = async (done: () => boolean) => {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((r) => setTimeout(r, 2));
  expect(done()).toBe(true);
};
const settle = () => new Promise((r) => setTimeout(r, 60));

/** A connected synth with unsaved work in both edit buffers, and patch 4 naming slot 3 of each. */
async function working() {
  const t = await connected();
  const { PortGoneError } = t;
  const { PATCH_PARAM_BY_ID, setParam } = await import('./protocol/patch');
  const { Cmd, encodeAscii, parseMessage } = await import('./protocol/sysex');
  const { slotText, SLOT_PARAM } = await import('./midi/slotNames');
  const kiwi = t.ports.kiwi;
  await settle();
  encodeAscii(kiwi.patternEdit, 0, 20, 'My pattern');
  encodeAscii(kiwi.sequenceEdit, 0, 20, 'My sequence');
  const work = { pattern: kiwi.patternEdit.slice(), sequence: kiwi.sequenceEdit.slice() };
  for (const id of Object.values(SLOT_PARAM)) setParam(kiwi.patches[3], PATCH_PARAM_BY_ID.get(id)!, 3);
  /** What calling up patch 4 loads. */
  const named = { pattern: work.pattern, sequence: kiwi.sequences[2] };
  const held = () => ({ pattern: kiwi.patternEdit, sequence: kiwi.sequenceEdit });
  const sent = () => kiwi.received.map((b) => parseMessage(b)?.cmd);
  const count = (cmd: number) => sent().filter((c) => c === cmd).length;
  /** Starts reading all names and returns once a few have arrived. */
  const reading = async () => {
    const done = t.app.readSlotNames();
    await until(() => (t.app.namesProgress ?? 0) >= 2);
    return { done };
  };
  /** Runs `then` the moment the synth is asked for a stored pattern. */
  const atStoredRead = (then: () => void) => {
    const handle = kiwi.handle.bind(kiwi);
    kiwi.handle = (b) => {
      const replies = handle(b);
      if (parseMessage(b)?.cmd !== Cmd.RequestPattern) return replies;
      kiwi.handle = handle;
      then();
      return replies;
    };
  };
  const unplug = () => t.ports.opened.at(-1)!.onError(new PortGoneError());
  const shown = () =>
    (['pattern', 'sequence'] as const).map((kind) => {
      const slot = t.app.editBuffer[PATCH_PARAM_BY_ID.get(SLOT_PARAM[kind])!.offset] & 0x0f;
      return slotText(kind, slot, t.app.storedNames[kind]);
    });
  const choose = (id: string, slot: number) => t.app.setPatchParam(PATCH_PARAM_BY_ID.get(id)!, slot);
  return { ...t, named, kiwi, work, held, sent, count, reading, atStoredRead, unplug, shown, choose, Cmd };
}

describe('a firmware update', () => {
  it('sends the synth nothing from the switching off until it has restarted', async () => {
    const { app, ports } = await connected();
    const { FirmwareJob } = await import('./ui/firmwareJob.svelte');
    app.setClockFrom('Drums');
    app.noteOn(60);
    const job = new FirmwareJob(async () => ({
      channel: <T>(receive: (value: T) => void) => receive,
      invoke: async <T>(_: string, args?: Record<string, unknown>) => (args!.onProgress as (p: object) => void)({ state: 'done' }) as T,
    }));
    await job.open();
    job.files = [{ kind: 'program', name: 'a.syx', version: null, bytes: Uint8Array.of(0xf0, 0xf7) }];
    job.prepare();
    await job.start();
    const open = ports.opened.length;
    const nothingSent = () => {
      expect(ports.opened.every((o) => o.closed)).toBe(true);
      expect(ports.opened).toHaveLength(open);
    };
    const meddle = async () => {
      await app.connect();
      await app.connectDemo();
      await ports.change();
      nothingSent();
    };
    expect(job.step).toBe('load');
    job.back();
    await meddle();
    await job.start();
    await job.send();
    job.light(true);
    expect(job.step).toBe('restart');
    await meddle();
    await job.restarted();
    expect(app.status).toBe('connected');
  });
});

describe('pattern and sequence names', () => {
  it('show only the number until the stored slot is read, whatever the edit buffers hold', async () => {
    const t = await working();
    t.kiwi.editBuffer = t.kiwi.patches[3].slice();
    await t.app.connect();
    await settle();
    expect(t.shown()).toEqual(['3', '3']);
    await t.app.readSlotNames();
    expect(t.shown()).toEqual(['3: Long Short Short', '3: Glass Tram']);
    t.choose('loadSequence', 1);
    expect(t.shown()[1]).toBe('1: Night Ferry');
  });
});

describe('reading all names', () => {
  it('reads every slot once for two clicks, and keeps the edit buffers', async () => {
    const t = await working();
    const first = await t.reading();
    await Promise.all([first.done, t.app.readSlotNames()]);
    expect(t.held()).toEqual(t.work);
    expect(t.count(t.Cmd.RequestSequence)).toBe(8);
    expect([t.app.namesProgress, t.app.savedBuffers, t.app.error]).toEqual([null, null, '']);
  });

  it('stops when canceled, and reads everything the next time', async () => {
    const t = await working();
    const { done } = await t.reading();
    t.app.cancelSlotNames();
    await done;
    expect(t.held()).toEqual(t.work);
    expect(t.count(t.Cmd.RequestSequence)).toBeLessThan(8);
    const before = t.count(t.Cmd.RequestSequence);
    await t.app.readSlotNames();
    expect(t.count(t.Cmd.RequestSequence)).toBe(before + 8);
    expect(t.held()).toEqual(t.work);
  });

  it('puts the edit buffers back before a patch load', async () => {
    const t = await working();
    await t.reading();
    await t.app.loadPatch(3);
    await settle();
    expect(t.sent().indexOf(t.Cmd.RequestPatch)).toBeGreaterThan(t.sent().lastIndexOf(t.Cmd.SequenceEditBuffer));
    expect(t.held()).toEqual(t.named);
  });

  it('puts the edit buffers back before a slot change reaches the synth', async () => {
    const t = await working();
    const { done } = await t.reading();
    t.choose('loadSequence', 3);
    await done;
    await settle();
    expect(t.sent().indexOf(t.Cmd.PatchParam)).toBeGreaterThan(t.sent().lastIndexOf(t.Cmd.SequenceEditBuffer));
    expect(t.held()).toEqual(t.work);
  });

  it('gives way to a long job, and does not start during one', async () => {
    const t = await working();
    await t.reading();
    let inside: unknown;
    await t.app.exclusive(async () => {
      inside = [t.app.namesProgress, t.held().sequence.slice()];
      const before = t.count(t.Cmd.RequestPattern);
      await t.app.readSlotNames();
      expect(t.count(t.Cmd.RequestPattern)).toBe(before);
    });
    expect(inside).toEqual([null, t.work.sequence]);
  });

  it.each(['connect', 'connectDemo'] as const)('puts the edit buffers back before %s closes the port', async (next) => {
    const t = await working();
    await t.reading();
    await t.app[next]();
    expect(t.held()).toEqual(t.work);
    expect([t.app.savedBuffers, t.app.namesProgress]).toEqual([null, null]);
  });

  it('keeps the copy through a lost port, and restores it to the same synth', async () => {
    const t = await working();
    await t.reading();
    t.unplug();
    expect(t.app.namesProgress).toBeNull();
    expect(t.app.savedBuffers?.sequence).toEqual(t.work.sequence);
    await t.app.connectDemo();
    expect(t.app.canRestore).toBe(false);
    await t.app.restoreSaved();
    expect(t.app.demoSynth!.sequenceEdit).not.toEqual(t.work.sequence);

    await t.app.connect();
    expect(t.app.canReadNames).toBe(false);
    expect(t.app.canRestore).toBe(true);
    await t.app.restoreSaved();
    expect(t.held()).toEqual(t.work);
    expect([t.app.savedBuffers, t.app.error]).toEqual([null, '']);
    expect(t.app.canReadNames).toBe(true);
  });

  it('sends nothing on a connection that was lost', async () => {
    const t = await working();
    t.ports.sendsAfterClose = true;
    await t.app.connect();
    await settle();
    let before = 0;
    t.atStoredRead(() => {
      before = t.kiwi.received.length;
      t.unplug();
    });
    await t.app.readSlotNames();
    expect(t.kiwi.received.length).toBe(before);
    expect(t.app.savedBuffers).not.toBeNull();
  });

  it('takes no name from a reply that arrived as the connection closed', async () => {
    const t = await working();
    t.atStoredRead(() => {
      const stop = t.ports.opened.at(-1)!.transport.onMessage(() => {
        stop();
        t.app.disconnect();
      });
    });
    await t.app.readSlotNames();
    await settle();
    expect(t.app.storedNames.pattern.every((n) => n === null)).toBe(true);
  });

  it('reports a restore the synth did not take, and offers it again', async () => {
    const t = await working();
    const handle = t.kiwi.handle.bind(t.kiwi);
    let deaf = true;
    t.kiwi.handle = (b) => (deaf && b[7] === t.Cmd.SequenceEditBuffer ? [] : handle(b));
    await t.app.readSlotNames();
    expect(t.app.error).toMatch('not put back');
    expect(t.app.savedBuffers?.sequence).toEqual(t.work.sequence);
    deaf = false;
    await t.app.restoreSaved();
    expect(t.held()).toEqual(t.work);
    expect([t.app.savedBuffers, t.app.error]).toEqual([null, '']);
  });
});

describe('an action that waited for a name read', () => {
  /** A connected synth mid-read, with an edit on screen. */
  const editing = async () => {
    const t = await working();
    await t.app.connect();
    await settle();
    const stored = () => t.kiwi.patches.map((p) => p.slice());
    const mine = () => String.fromCharCode(...t.app.editBuffer.subarray(0, 20)).trim();
    const name = (index: number) => String.fromCharCode(...t.kiwi.patches[index].subarray(0, 20)).trim();
    t.app.setPatchName('MY EDIT');
    await settle();
    await t.reading();
    return { ...t, stored, mine, name };
  };

  it('stores what was on screen when WRITE was pressed', async () => {
    const t = await editing();
    const write = t.app.storeEditBuffer(10);
    t.app.setPatchName('LATER');
    expect(await write).toBe(true);
    await settle();
    expect(t.name(10)).toBe('MY EDIT');
    expect(t.mine()).toBe('LATER');
    expect(t.app.dirty).toBe(true);
    // Storing loaded the older sound into the synth; it plays the one on screen again.
    expect(String.fromCharCode(...t.kiwi.editBuffer.subarray(0, 5))).toBe('LATER');
  });

  it('writes nothing after the connection changed, and says so', async () => {
    const t = await editing();
    const before = t.stored();
    let write!: Promise<boolean>;
    t.atStoredRead(() => {
      write = t.app.storeEditBuffer(10);
      t.unplug();
    });
    await until(() => !!write);
    await t.app.connect();
    expect(await write).toBe(false);
    expect(t.stored()).toEqual(before);
    expect(t.app.error).toMatch('Connection changed');
  }, 15_000);

  it('ignores WRITE while a patch load is waiting', async () => {
    const t = await editing();
    const before = t.stored();
    const load = t.app.loadPatch(3);
    expect(await t.app.storeEditBuffer(3)).toBe(false);
    await load;
    expect(t.stored()).toEqual(before);
    expect(await t.app.storeEditBuffer(10)).toBe(true);
  });

  it('completes on the old connection when Reconnect is pressed during the wait', async () => {
    const t = await editing();
    const write = t.app.storeEditBuffer(10);
    await t.app.connect();
    expect(await write).toBe(true);
    expect(t.name(10)).toBe('MY EDIT');
  });

  it.each([
    ['a patch load', (app: Awaited<ReturnType<typeof working>>['app']) => app.loadPatch(3)],
    ['an audition', (app: Awaited<ReturnType<typeof working>>['app']) => app.auditionPatch(app.editBuffer)],
    ['a long job', (app: Awaited<ReturnType<typeof working>>['app']) => app.exclusive(async () => void (await app.loadPatch(3)))],
  ])('drops %s when the demo was opened meanwhile', async (_, act) => {
    const t = await editing();
    let done: Promise<unknown> | undefined;
    t.atStoredRead(() => {
      done = act(t.app);
      t.unplug();
    });
    await until(() => !!done);
    await t.app.connectDemo();
    const demo = () => t.app.demoSynth!.received.length;
    const before = demo();
    await done;
    await settle();
    expect(demo()).toBe(before);
    expect(t.app.error).toMatch('Connection changed');
  }, 15_000);

  it('holds an audition until the edit buffers are back', async () => {
    const t = await editing();
    await t.app.auditionPatch(t.kiwi.patches[3]);
    expect(t.sent().lastIndexOf(t.Cmd.PatchEditBuffer)).toBeGreaterThan(t.sent().lastIndexOf(t.Cmd.SequenceEditBuffer));
    expect(t.held()).toEqual(t.work);
    expect(t.app.namesProgress).toBeNull();
  });

  it('holds a store until the edit buffers are back', async () => {
    const t = await editing();
    await t.app.storeEditBuffer(10);
    expect(t.sent().lastIndexOf(t.Cmd.Patch)).toBeGreaterThan(t.sent().lastIndexOf(t.Cmd.SequenceEditBuffer));
  });

  it('holds a whole patch until the edit buffers are back', async () => {
    const t = await editing();
    const from = t.sent().length;
    t.app.setPatchName('WHOLE');
    await until(() => t.app.namesProgress === null);
    await settle();
    const after = t.sent().slice(from);
    expect(after.indexOf(t.Cmd.PatchEditBuffer)).toBeGreaterThan(after.lastIndexOf(t.Cmd.SequenceEditBuffer));
  });

  it('says it is waiting while Reconnect or Demo holds for the restore', async () => {
    const t = await editing();
    const demo = t.app.connectDemo();
    expect(t.app.waiting).toBe(true);
    await demo;
    expect(t.app.waiting).toBe(false);
  });
});

describe('closing the window', () => {
  it('waits for a name read to put the edit buffers back', async () => {
    const t = await working();
    await t.reading();
    expect(await t.app.prepareClose()).toBe(true);
    expect(t.held()).toEqual(t.work);
    expect(t.app.savedBuffers).toBeNull();
  });

  it('is refused, with a warning, while a copy is still kept', async () => {
    const t = await working();
    await t.reading();
    t.unplug();
    expect(await t.app.prepareClose()).toBe(false);
    expect(t.app.error).toMatch('would be lost');
  });
});

describe('settings, loads, writes and undo around a name read', () => {
  /** Mid-read, with patch 1 loaded and its cutoff at 1000. */
  const mixing = async () => {
    const t = await working();
    const { PATCH_PARAM_BY_ID, getParam } = await import('./protocol/patch');
    const { session } = await import('./ui/modern/session.svelte');
    const def = (id: string) => PATCH_PARAM_BY_ID.get(id)!;
    const edit = (id: string, v: number) => session.edit(id, v);
    const cutoff = (p: Uint8Array) => getParam(p, def('vcfCutoff'));
    const sub = (p: Uint8Array) => getParam(p, def('subLevel'));
    const inStep = () => expect(t.kiwi.editBuffer).toEqual(t.app.editBuffer);
    await t.app.loadPatch(0);
    edit('vcfCutoff', 1000);
    await settle();
    const { done } = await t.reading();
    return { ...t, session, edit, cutoff, sub, inStep, done };
  };

  it('keep a setting changed while a load waits away from the loaded patch', async () => {
    const t = await mixing();
    const load = t.app.loadPatch(3);
    t.edit('subLevel', 700);
    t.app.setPatchName('Outgoing');
    await load;
    await settle();
    t.inStep();
    expect(t.kiwi.editBuffer).toEqual(t.kiwi.patches[3]);
    expect([t.app.currentIndex, t.app.dirty]).toEqual([3, false]);
    expect(t.held()).toEqual(t.named);
    // Undo still has the outgoing sound, with that setting.
    t.session.undo();
    await settle();
    t.inStep();
    expect([t.app.currentIndex, t.app.dirty, t.sub(t.app.editBuffer)]).toEqual([0, true, 700]);
  });

  it('store the sound as pressed, and send a setting changed during the wait after it', async () => {
    const t = await mixing();
    const from = t.sent().length;
    const write = t.app.storeEditBuffer(0);
    t.edit('vcfCutoff', 2222);
    expect(await write).toBe(true);
    await settle();
    expect(t.cutoff(t.kiwi.patches[0])).toBe(1000);
    t.inStep();
    const after = t.sent().slice(from);
    expect(after.indexOf(t.Cmd.PatchParam)).toBeGreaterThan(after.indexOf(t.Cmd.Patch));
    expect([t.app.dirty, t.session.loadedValue('vcfCutoff'), t.cutoff(t.app.library.patches[0]!)]).toEqual([true, 1000, 1000]);
  });

  it('write to the patch pressed, then load the next, in that order', async () => {
    const t = await mixing();
    const write = t.app.storeEditBuffer(0);
    const load = t.app.loadPatch(3);
    expect(await write).toBe(true);
    await load;
    await settle();
    expect(t.cutoff(t.kiwi.patches[0])).toBe(1000);
    t.inStep();
    expect([t.app.currentIndex, t.app.dirty]).toEqual([3, false]);
  });

  it('hold an undone load until the edit buffers are back', async () => {
    const t = await mixing();
    await t.app.loadPatch(3);
    await t.reading();
    const from = t.sent().length;
    t.session.undo();
    expect([t.app.currentIndex, t.app.dirty]).toEqual([0, true]);
    await until(() => t.app.namesProgress === null);
    await settle();
    const after = t.sent().slice(from);
    expect(after.indexOf(t.Cmd.PatchEditBuffer)).toBeGreaterThan(after.lastIndexOf(t.Cmd.SequenceEditBuffer));
    expect(t.cutoff(t.kiwi.editBuffer)).toBe(1000);
    t.inStep();
    expect(t.held()).toEqual(t.named);
  });

  it('show the patch a waiting load brought when Reconnect was pressed too', async () => {
    const t = await mixing();
    const load = t.app.loadPatch(3);
    t.edit('subLevel', 700);
    await t.app.connect();
    await load;
    await settle();
    t.inStep();
    expect(t.kiwi.editBuffer).toEqual(t.kiwi.patches[3]);
    expect([t.app.currentIndex, t.app.dirty, t.app.error]).toEqual([3, false, '']);
  });

  it.each([
    ['a slot change', (t: Awaited<ReturnType<typeof mixing>>) => t.choose('loadSequence', 2)],
    ['a load', (t: Awaited<ReturnType<typeof mixing>>) => void t.app.loadPatch(3)],
    ['a write', (t: Awaited<ReturnType<typeof mixing>>) => void t.app.storeEditBuffer(0)],
  ])('send the first edit after a reconnect at once, though %s was waiting when the port was lost', async (_, act) => {
    const t = await mixing();
    t.atStoredRead(() => {
      act(t);
      t.unplug();
    });
    await until(() => !t.app.client);
    await t.app.connect();
    expect(t.app.loading).toBe(0);
    t.edit('vcfCutoff', 3333);
    // Well before the request left on the lost port times out.
    await settle();
    expect(t.cutoff(t.kiwi.editBuffer)).toBe(3333);
    await t.done;
    await settle();
    t.inStep();
    expect(t.app.loading).toBe(0);
  }, 15_000);

  it('wait for the end of a long job, which leaves the sound on screen playing', async () => {
    const t = await mixing();
    await t.app.exclusive(async () => {
      await t.app.client!.getPatch(7);
      t.edit('vcfCutoff', 2222);
      t.app.setPatchName('Meanwhile');
      expect(await t.app.storeEditBuffer(0)).toBe(false);
      await settle();
      expect(t.kiwi.editBuffer).toEqual(t.kiwi.patches[7]);
      await t.app.resendSound();
    });
    await settle();
    t.inStep();
    expect([t.cutoff(t.kiwi.editBuffer), t.app.dirty]).toEqual([2222, true]);
  });

  it('end a held note on the old connection when Reconnect waits', async () => {
    const t = await mixing();
    const old = t.ports.opened.at(-1)!;
    const notes: string[] = [];
    const send = old.transport.send;
    old.transport.send = (b) => {
      if (b[0] < 0xf0) notes.push(`${b[0].toString(16)} ${b[1]}${old.closed ? ' closed' : ''}`);
      send(b);
    };
    t.app.noteOn(60);
    await t.app.connect();
    expect(notes).toEqual(['90 60', '80 60']);
  });

  it('let a waiting write out before the window closes', async () => {
    const t = await mixing();
    void t.app.storeEditBuffer(5);
    expect(await t.app.prepareClose()).toBe(true);
    expect(t.cutoff(t.kiwi.patches[5])).toBe(1000);
  });
});

const nameOf = (p: Uint8Array) => String.fromCharCode(...p.subarray(0, 20)).trim();
const renamed = (p: Uint8Array, name: string) => {
  const copy = p.slice();
  for (let i = 0; i < 20; i++) copy[i] = i < name.length ? name.charCodeAt(i) : 0x20;
  return copy;
};
type Connected = Awaited<ReturnType<typeof connected>>;
/** The sound on screen and the sound the synth plays. */
const heard = ({ app, ports }: Connected) => [nameOf(app.editBuffer), nameOf(ports.kiwi.editBuffer)];
/** A job on the library that STOP is pressed for once `stop` says so. */
const job = (stop = () => false, step = () => {}, doing = '') => ({
  start: (what: string) => void (doing = what),
  end: () => {},
  set progress(_: number) {
    if (doing !== 'Checking') step();
  },
  get canceled() {
    return stop();
  },
});
/** The WRITE key: stores over the patch number shown, if there is one. */
const pressWrite = async ({ app }: Connected) => app.currentIndex !== null && app.storeEditBuffer(app.currentIndex);
/** A connected synth with patch 1 loaded. */
async function onPatchOne() {
  const t = await connected();
  await t.app.loadPatch(0);
  await settle();
  return t;
}
/** Starts a long job and returns the function that ends it. */
function startJob({ app }: Connected) {
  let finish = () => {};
  const done = app.exclusive(() => new Promise<void>((r) => (finish = r)));
  return async () => {
    finish();
    await done;
    await settle();
  };
}

describe('while a long job runs', () => {
  const actions = {
    'Manual': ({ app }: Connected) => app.loadEditBuffer(),
    'a patch load': ({ app }: Connected) => app.loadPatch(7),
    'an audition': ({ app, ports }: Connected) => app.auditionPatch(ports.kiwi.patches[7], null),
  };

  it.each(Object.keys(actions) as (keyof typeof actions)[])('ignores %s', async (action) => {
    const t = await onPatchOne();
    const end = startJob(t);
    await t.app.client!.getPatch(19);
    await actions[action](t);
    expect(t.app.jobRunning).toBe(true);
    expect([nameOf(t.app.editBuffer), t.app.currentIndex, nameOf(t.ports.kiwi.editBuffer)]).toEqual(['Patch 1', 0, 'Patch 20']);
    await t.app.resendSound();
    await end();
    expect(t.app.jobRunning).toBe(false);
    expect(heard(t)).toEqual(['Patch 1', 'Patch 1']);
    await pressWrite(t);
    expect(nameOf(t.ports.kiwi.patches[0])).toBe('Patch 1');
  });

  it('ignores Manual pressed while the job waits for a name read', async () => {
    const t = await onPatchOne();
    const names = t.app.readSlotNames();
    const job = t.app.exclusive(async () => {
      await t.app.client!.getPatch(19);
      await t.app.resendSound();
    });
    const manual = t.app.loadEditBuffer();
    await Promise.all([names, job, manual]);
    await settle();
    expect([nameOf(t.app.editBuffer), t.app.loading]).toEqual(['Patch 1', 0]);
  });

  it('takes loads again after a reconnect cut the job off', async () => {
    const t = await onPatchOne();
    const end = startJob(t);
    // The port goes, which is what takes a connection away from a running job.
    t.app.disconnect();
    await t.app.connect();
    expect(t.app.jobRunning).toBe(false);
    await end();
    await t.app.loadPatch(7);
    expect(t.app.currentIndex).toBe(7);
  });
});

describe('the patch number after connecting', () => {
  it('stays when the synth holds the sound on screen, unsaved edits included', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    await t.app.connect();
    expect([t.app.currentIndex, nameOf(t.app.editBuffer), t.app.dirty]).toEqual([0, 'MY EDIT', true]);
  });

  it('goes blank when Reconnect cuts a patch load off', async () => {
    const t = await onPatchOne();
    void t.app.loadPatch(3);
    // Microtasks only: the synth has the request and its reply is still on the way.
    for (let i = 0; i < 20 && nameOf(t.ports.kiwi.editBuffer) !== 'Patch 4'; i++) await Promise.resolve();
    expect([nameOf(t.ports.kiwi.editBuffer), t.app.currentIndex]).toEqual(['Patch 4', 0]);
    await t.app.connect();
    await settle();
    expect([nameOf(t.app.editBuffer), t.app.currentIndex]).toEqual(['Patch 4', null]);
    await pressWrite(t);
    expect(nameOf(t.ports.kiwi.patches[0])).toBe('Patch 1');
  });

  it('goes blank on leaving the demo for a synth with another sound', async () => {
    const t = await connected();
    t.ports.kiwi.editBuffer = t.ports.kiwi.patches[100].slice();
    await t.app.connectDemo();
    await t.app.loadPatch(5);
    await t.app.connect();
    expect([nameOf(t.app.editBuffer), t.app.currentIndex]).toEqual(['Patch 101', null]);
  });

  it('goes blank when the port was lost during a long job', async () => {
    const t = await onPatchOne();
    await t.app.exclusive(async () => {
      await t.app.client!.getPatch(12);
      t.ports.opened.at(-1)!.onError(new t.PortGoneError());
    });
    await t.app.connect();
    expect([nameOf(t.app.editBuffer), t.app.currentIndex]).toEqual(['Patch 13', null]);
    await t.app.loadPatch(2);
    expect(t.app.currentIndex).toBe(2);
  });
});

describe('a patch load overtaken by an audition', () => {
  it('leaves the auditioned sound on screen and playing', async () => {
    const t = await onPatchOne();
    const load = t.app.loadPatch(7);
    await t.app.auditionPatch(renamed(t.ports.kiwi.patches[50], 'Imported'), null);
    await load;
    await settle();
    expect([...heard(t), t.app.currentIndex]).toEqual(['Imported', 'Imported', null]);
  });

  it('still arrives when it was asked for after the audition', async () => {
    const t = await onPatchOne();
    const names = t.app.readSlotNames();
    const audition = t.app.auditionPatch(renamed(t.ports.kiwi.patches[50], 'Imported'), null);
    const load = t.app.loadPatch(7);
    await Promise.all([names, audition, load]);
    await settle();
    expect([...heard(t), t.app.currentIndex]).toEqual(['Patch 8', 'Patch 8', 7]);
  });
});

describe('Write all', () => {
  const writes = (t: Connected, ...indices: number[]) => indices.map((index) => ({ index, data: renamed(t.ports.kiwi.patches[index], `New ${index + 1}`) }));
  const stored = (t: Connected, ...indices: number[]) => indices.map((i) => nameOf(t.ports.kiwi.patches[i]));

  it('writes the patches as they were when it was pressed', async () => {
    const t = await onPatchOne();
    const list = writes(t, 6, 7);
    const done = t.app.library.write(list, job());
    list[1].data.set(renamed(list[1].data, 'Later'));
    await done;
    expect(stored(t, 6, 7)).toEqual(['New 7', 'New 8']);
  });

  it('shows and plays the new patch when it rewrote the current one', async () => {
    const t = await onPatchOne();
    await t.app.library.write(writes(t, 0, 7), job());
    await settle();
    expect([...heard(t), t.app.currentIndex, t.app.dirty]).toEqual(['New 1', 'New 1', 0, false]);
    await pressWrite(t);
    expect(stored(t, 0)).toEqual(['New 1']);
  });

  it('keeps unsaved edits, which then have no slot', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    await t.app.library.write(writes(t, 0, 7), job());
    await settle();
    expect([...heard(t), t.app.currentIndex, t.app.dirty]).toEqual(['MY EDIT', 'MY EDIT', null, true]);
    expect(stored(t, 0, 7)).toEqual(['New 1', 'New 8']);
  });

  it('keeps the screen when the current patch was not reached', async () => {
    const t = await onPatchOne();
    let done = 0;
    await t.app.loadPatch(7);
    await t.app.library.write(writes(t, 0, 7), job(() => done > 0, () => done++));
    await settle();
    expect([...heard(t), t.app.dirty]).toEqual(['Patch 8', 'Patch 8', false]);
    expect(stored(t, 0, 7)).toEqual(['New 1', 'Patch 8']);
  });

  it('stops when the connection changes, and keeps what was not written', async () => {
    const t = await onPatchOne();
    t.app.library.add(new Map(writes(t, 6, 7).map((w) => [w.index, w.data])));
    await t.app.library.write(writes(t, 6, 7), job(undefined, () => t.app.disconnect()));
    expect(t.app.error).toBe('Connection changed: not all patches were written');
    expect(stored(t, 6, 7)).toEqual(['New 7', 'Patch 8']);
    expect([...t.app.library.changes.keys()]).toEqual([7]);
  });
});

describe('a sequence from a file', () => {
  const sequence = () => Uint8Array.from({ length: 1659 }, (_, i) => (i * 7) % 128);

  it('replaces the loaded one and leaves the stored ones alone', async () => {
    const { app } = await import('./state.svelte');
    await app.connectDemo();
    const stored = await app.client!.getSequence(0);
    await app.loadSequence(sequence());
    expect([...(await app.client!.getSequenceEditBuffer())]).toEqual([...sequence()]);
    expect([...(await app.client!.getSequence(0))]).toEqual([...stored]);
  });

  it('is reported when the synth holds something else afterwards', async () => {
    const { app } = await import('./state.svelte');
    await app.connectDemo();
    const transport = app.client!.transport;
    const send = transport.send.bind(transport);
    transport.send = (b) => send(b[7] === 0x14 ? Uint8Array.from(b, (x, i) => (i === 900 ? x ^ 1 : x)) : b);
    await expect(app.loadSequence(sequence())).rejects.toThrow('did not arrive whole');
  });

  it('needs a synth', async () => {
    const { app } = await import('./state.svelte');
    app.disconnect();
    await expect(app.loadSequence(sequence())).rejects.toThrow('Connect');
  });
});

describe('a sequence from a file and the hold on the edit buffers', () => {
  const sequence = () => Uint8Array.from({ length: 1659 }, (_, i) => (i * 7) % 128);

  it('waits for a name read, and is not put back over', async () => {
    const t = await working();
    const { done } = await t.reading();
    expect(await t.app.loadSequence(sequence())).toBe(true);
    await done;
    await t.app.client!.idle();
    expect([...t.kiwi.sequenceEdit]).toEqual([...sequence()]);
    expect([t.app.savedBuffers, t.app.loading, t.app.error]).toEqual([null, 0, '']);
  });

  it('holds off a name read and Write until it has arrived, and the next read keeps it', async () => {
    const t = await working();
    const arriving = t.app.loadSequence(sequence());
    expect([t.app.canReadNames, await t.app.storeEditBuffer(9)]).toEqual([false, false]);
    await t.app.readSlotNames();
    expect(t.count(t.Cmd.RequestSequence)).toBe(0);
    expect(await arriving).toBe(true);
    await t.app.readSlotNames();
    expect(t.count(t.Cmd.RequestSequence)).toBe(8);
    expect([...t.kiwi.sequenceEdit]).toEqual([...sequence()]);
  });

  it('is not sent while a long job runs', async () => {
    const t = await working();
    let end = () => {};
    const job = t.app.exclusive(() => new Promise<void>((r) => (end = r)));
    expect(await t.app.loadSequence(sequence())).toBe(false);
    expect(t.count(t.Cmd.SequenceEditBuffer)).toBe(0);
    end();
    await job;
  });

  it('says nothing when the connection it was sent on has gone', async () => {
    const t = await working();
    const arriving = t.app.loadSequence(sequence());
    t.app.disconnect();
    expect(await arriving).toBe(false);
  });
});

describe('WRITE that does not take', () => {
  const protect = (t: Connected) => (t.ports.kiwi.memoryProtected = true);
  const sysexOff = (t: Connected) => (t.ports.kiwi.globals[0x05] = 0);
  /** The synth keeps the slot as it was, with its switch off. */
  const refuse = (t: Connected) => {
    const handle = t.ports.kiwi.handle.bind(t.ports.kiwi);
    t.ports.kiwi.handle = (b) => (b[7] === 0x06 ? [] : handle(b));
  };

  it.each([
    ['memory protect is on', protect, 'Memory protect is on (switch on the back).'],
    ['the slot keeps its sound', refuse, 'Not stored: the slot still holds something else.'],
    ['nothing is read back', sysexOff, 'Not checked: the Kiwi-106 did not answer.'],
  ])('keeps EDITED, the library and the import when %s', { timeout: 20000 }, async (_, spoil, message) => {
    const t = await onPatchOne();
    const imported = renamed(t.ports.kiwi.patches[7], 'Imported');
    t.app.library.add(new Map([[7, imported]]));
    t.app.setPatchName('MY EDIT');
    await settle();
    const read = t.app.library.patches;
    spoil(t);
    expect(await t.app.storeEditBuffer(6)).toBe(false);
    expect([t.app.error, t.app.dirty, t.app.currentIndex, t.app.loading]).toEqual([message, true, 0, 0]);
    expect(t.app.library.patches).toBe(read);
    expect(t.app.library.changes.get(7)).toBe(imported);
  });

  it('leaves the synth playing the sound on screen', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    protect(t);
    await t.app.storeEditBuffer(7);
    await settle();
    expect(heard(t)).toEqual(['MY EDIT', 'MY EDIT']);
  });

  it('stops WRITE ALL at the first slot when protected', async () => {
    const t = await onPatchOne();
    const list = new Map([1, 2].map((i) => [i, renamed(t.ports.kiwi.patches[i], 'X')]));
    t.app.library.add(list);
    protect(t);
    await t.app.library.write([...list].map(([index, data]) => ({ index, data })), job());
    expect([t.app.error, t.app.library.changes.size]).toEqual(['Memory protect is on (switch on the back).', 2]);
    expect(t.ports.kiwi.received.filter((m) => m[7] === 0x06)).toHaveLength(1);
  });

  it('goes on past a slot that differs in WRITE ALL, and names it', async () => {
    const t = await onPatchOne();
    const list = new Map([1, 2].map((i) => [i, renamed(t.ports.kiwi.patches[i], 'X')]));
    t.app.library.add(list);
    const handle = t.ports.kiwi.handle.bind(t.ports.kiwi);
    t.ports.kiwi.handle = (b) => (b[7] === 0x06 && b[9] === 1 ? [] : handle(b));
    await t.app.library.write([...list].map(([index, data]) => ({ index, data })), job());
    expect([t.app.error, [...t.app.library.changes.keys()]]).toEqual(['Not stored: 1-12.', [1]]);
    expect([nameOf(t.app.library.patches[1] ?? new Uint8Array()), nameOf(t.app.library.patches[2]!)]).toEqual(['Patch 2', 'X']);
  });
});

describe('pattern and sequence edits only the synth holds', () => {
  it.each([
    ['WRITE', (t: Connected) => t.app.storeEditBuffer(7)],
    ['a library read', (t: Connected) => t.app.library.read([6, 7], job())],
  ])('outlast %s of a patch that names a stored sequence', async (_, act) => {
    const t = await onPatchOne();
    const { kiwi } = t.ports;
    kiwi.patches[7][0x57] = 2;
    t.app.setPatchParam(PATCH_PARAM_BY_ID.get('loadSequence')!, 2);
    await settle();
    kiwi.sequenceEdit = kiwi.sequences[0].slice();
    kiwi.patternEdit = kiwi.patterns[0].slice();
    await act(t);
    await settle();
    expect(t.app.error).toBe('');
    expect([kiwi.sequenceEdit, kiwi.patternEdit]).toEqual([kiwi.sequences[0], kiwi.patterns[0]]);
  });
});

describe('a stored patch in which the synth set something its own way', () => {
  /** The synth stores `at` as `value`, whatever arrives. */
  const forces = (t: Connected, at: number, value: number) => {
    const handle = t.ports.kiwi.handle.bind(t.ports.kiwi);
    t.ports.kiwi.handle = (b) => {
      if (b[7] !== 0x06) return handle(b);
      const m = b.slice();
      m[10 + at] = value;
      return handle(m);
    };
  };

  it('counts as stored, is named, and shows as the slot holds it', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    forces(t, 0x65, 12);
    expect(await t.app.storeEditBuffer(7)).toBe(true);
    expect([t.app.error, t.app.dirty, t.app.currentIndex]).toEqual(['Stored. The Kiwi-106 changed: Seq transpose.', false, 7]);
    expect([t.app.editBuffer[0x65], t.app.library.patches[7]![0x65]]).toEqual([12, 12]);
  });

  it('does not count when only such a setting was edited and memory protect kept the slot', async () => {
    const t = await onPatchOne();
    const { PATCH_PARAM_BY_ID, setParam } = await import('./protocol/patch');
    const edited = t.ports.kiwi.patches[0].slice();
    setParam(edited, PATCH_PARAM_BY_ID.get('portamentoRate')!, 900);
    await t.app.auditionPatch(edited, 0);
    t.ports.kiwi.memoryProtected = true;
    expect(await t.app.storeEditBuffer(0)).toBe(false);
    expect(t.app.error).toBe('Memory protect is on (switch on the back).');
  });

  it('does not count when any other setting differs', async () => {
    const t = await onPatchOne();
    forces(t, 0x20, t.ports.kiwi.patches[0][0x20] ^ 1);
    expect(await t.app.storeEditBuffer(7)).toBe(false);
    expect(t.app.error).toBe('Not stored: the slot still holds something else.');
  });

  it('is written by WRITE ALL without complaint', async () => {
    const t = await onPatchOne();
    const list = new Map([1, 2].map((i) => [i, renamed(t.ports.kiwi.patches[i], 'X')]));
    t.app.library.add(list);
    forces(t, 0x65, 12);
    await t.app.library.write([...list].map(([index, data]) => ({ index, data })), job());
    expect([t.app.error, t.app.library.changes.size, t.app.library.patches[1]![0x65]]).toEqual(['', 0, 12]);
  });
});

describe('changes not on the synth', () => {
  const file = (t: Connected, index: number, name: string) => new Map([[index, renamed(t.ports.kiwi.patches[index], name)]]);
  const names = (t: Connected, ...slots: number[]) => slots.map((i) => nameOf(t.app.library.at(i)!));
  const wrote = (t: Connected) => t.ports.kiwi.received.filter((m) => m[7] === 0x06).length;

  it('are swapped, copied and undone without anything being stored', async () => {
    const t = await onPatchOne();
    const { library } = t.app;
    await library.rearrange('swap', [1, 2], 9, job());
    expect(names(t, 1, 2, 9, 10)).toEqual(['Patch 10', 'Patch 11', 'Patch 2', 'Patch 3']);
    await library.rearrange('copy', [9], 10, job());
    library.add(file(t, 9, 'A'));
    expect(names(t, 10, 9)).toEqual(['Patch 2', 'A']);
    library.undo();
    library.undo();
    expect(names(t, 10, 9)).toEqual(['Patch 3', 'Patch 2']);
    // Storing here would leave the patch that waits for this slot nowhere.
    expect([await t.app.storeEditBuffer(9), wrote(t)]).toEqual([false, 0]);
    // Putting it back leaves nothing to write.
    await library.rearrange('swap', [9, 10], 1, job());
    expect([library.changes.size, wrote(t)]).toEqual([0, 0]);
  });

  it('are kept through a reconnect, and dropped by DISCARD', async () => {
    const t = await onPatchOne();
    t.app.library.add(file(t, 0, 'A'));
    await t.app.connect();
    await t.app.loadPatch(0);
    expect(names(t, 0)).toEqual(['A']);
    t.app.library.discard();
    expect(names(t, 0)).toEqual(['Patch 1']);
    t.app.library.undo();
    expect(names(t, 0)).toEqual(['A']);
  });

  const write = (t: Connected) => t.app.library.write([...t.app.library.changes].map(([index, data]) => ({ index, data })), job());

  it.each([
    ['here', async () => {}],
    ['after a reconnect', (t: Connected) => t.app.connect()],
    ['after reading it again', (t: Connected) => t.app.library.read([1], job())],
  ])('replace no patch stored at the synth since it was read, %s', async (_, first) => {
    const t = await onPatchOne();
    await t.app.library.rearrange('swap', [1], 9, job());
    t.ports.kiwi.patches[1] = renamed(t.ports.kiwi.patches[1], 'Newer');
    await first(t);
    await write(t);
    expect([wrote(t), t.app.error.slice(0, 48)]).toEqual([0, 'Changed on the synth since it was read: 1-12. No']);
    // The swap now moves the newer one.
    await write(t);
    expect([1, 9].map((i) => nameOf(t.ports.kiwi.patches[i]))).toEqual(['Patch 10', 'Newer']);
  });

  it('let nothing be stored or undone over a swap that was half written', async () => {
    const t = await onPatchOne();
    await t.app.library.rearrange('swap', [1], 9, job());
    const list = [...t.app.library.changes].map(([index, data]) => ({ index, data })).sort((a, b) => a.index - b.index);
    let done = 0;
    await t.app.library.write(list, job(() => done > 0, () => done++));
    expect([nameOf(t.ports.kiwi.patches[1]), t.app.library.canUndo]).toEqual(['Patch 10', false]);
    await t.app.connect();
    expect(await t.app.storeEditBuffer(9)).toBe(false);
    // The demo has its own changes.
    await t.app.connectDemo();
    expect([t.app.library.changes.size, t.app.library.unsaved]).toEqual([0, true]);
    await t.app.connect();
    expect(names(t, 9)).toEqual(['Patch 2']);
    await write(t);
    expect(nameOf(t.ports.kiwi.patches[9])).toBe('Patch 2');
  });

  it('take no slot that cannot be read', async () => {
    const t = await onPatchOne();
    t.app.disconnect();
    await t.app.library.rearrange('swap', [1], 9, job());
    expect([t.app.library.changes.size, t.app.error]).toEqual([0, 'Connect the Kiwi-106 to read those patches first']);
  });

  it('are written only on a second press of WRITE', async () => {
    const t = await onPatchOne();
    // Longer than a double-click.
    const pause = () => new Promise((r) => setTimeout(r, 420));
    const { WriteAll } = await import('./ui/writeAll.svelte');
    const key = new WriteAll();
    t.app.library.add(new Map([...file(t, 70, 'B'), ...file(t, 3, 'A')]));
    expect(key.press()).toBeNull();
    expect([key.armed, key.groups]).toEqual([true, [1, 2]]);
    await pause();
    expect(key.press()!.map((w) => w.index)).toEqual([3, 70]);
    // What is armed is the changes that were named.
    key.press();
    t.app.library.add(file(t, 5, 'C'));
    await pause();
    expect(key.press()).toBeNull();
  });
});

describe('the connection while a job runs', () => {
  it.each(['connect', 'connectDemo'] as const)('is not replaced by %s', async (next) => {
    const t = await onPatchOne();
    const end = startJob(t);
    const client = t.app.client;
    await t.app[next]();
    expect([t.app.client === client, t.app.demo, t.app.jobRunning]).toEqual([true, false, true]);
    await end();
  });

  it('gets the unsaved sound back when the port went during a job', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    const end = startJob(t);
    t.app.disconnect();
    // A job reading slots leaves one of them in the synth's edit buffer.
    t.ports.kiwi.editBuffer = t.ports.kiwi.patches[34].slice();
    await t.app.connect();
    await end();
    await settle();
    expect([...heard(t), t.app.currentIndex, t.app.dirty]).toEqual(['MY EDIT', 'MY EDIT', 0, true]);
  });

  it('forgets the unsaved sound once the demo has taken its place', async () => {
    const t = await onPatchOne();
    t.app.setPatchName('MY EDIT');
    await settle();
    const end = startJob(t);
    t.app.disconnect();
    await end();
    await t.app.connectDemo();
    await t.app.loadPatch(9);
    t.ports.kiwi.received.length = 0;
    await t.app.connect();
    await settle();
    expect(heard(t)).toEqual(['MY EDIT', 'MY EDIT']);
    expect(t.ports.kiwi.received.filter((m) => m[7] === 0x04)).toHaveLength(0);
  });

  it.each(['connect', 'connectDemo'] as const)('is not replaced by %s while a WRITE is checked', async (next) => {
    const t = await onPatchOne();
    const client = t.app.client;
    const writing = t.app.storeEditBuffer(7);
    await t.app[next]();
    expect([t.app.client === client, t.app.demo, await writing, t.app.synthBusy]).toEqual([true, false, true, false]);
  });

  it('runs no voice test', async () => {
    const t = await onPatchOne();
    const { audioIn } = await import('./diag/audio.svelte');
    const { voiceTest } = await import('./diag/runner.svelte');
    audioIn.startDemo(t.ports.kiwi);
    const end = startJob(t);
    const asked = t.ports.kiwi.received.length;
    await voiceTest.run();
    expect([voiceTest.running, t.ports.kiwi.received.length]).toEqual([false, asked]);
    await end();
    audioIn.stop();
  });

  it('writes no patches', async () => {
    const t = await onPatchOne();
    const end = startJob(t);
    await t.app.library.write([{ index: 3, data: renamed(t.ports.kiwi.patches[3], 'X') }], job());
    await end();
    expect(nameOf(t.ports.kiwi.patches[3])).toBe('Patch 4');
  });
});

describe('a new device ID set on the Global page', () => {
  it('is used for what follows', async () => {
    const t = await onPatchOne();
    const { GLOBAL_PARAM_BY_ID } = await import('./protocol/global');
    // The synth answers to its new ID as soon as it has it.
    const kiwi = t.ports.kiwi;
    const handle = kiwi.handle.bind(kiwi);
    kiwi.handle = (b) => {
      const replies = handle(b);
      kiwi.deviceId = kiwi.globals[0x03];
      return replies;
    };
    t.app.setGlobalParam(GLOBAL_PARAM_BY_ID.get('deviceId')!, 3);
    t.app.setPatchName('MY EDIT');
    expect(await t.app.storeEditBuffer(9)).toBe(true);
    expect(nameOf(kiwi.patches[9])).toBe('MY EDIT');
  });
});

describe('a search that finds nothing', () => {
  async function searched(edit: (ports: FakePorts) => void) {
    vi.resetModules();
    fake.stored.clear();
    const ports = new FakePorts();
    edit(ports);
    fake.ports = ports;
    const { app } = await import('./state.svelte');
    const { PROBLEMS } = await import('./connection');
    await app.connect();
    return { app, PROBLEMS };
  }

  it('says there are no ports when there are none to try', async () => {
    const { app, PROBLEMS } = await searched((p) => (p.outputs = []));
    expect([app.status, app.midiAccess, app.error]).toEqual(['idle', 'ready', PROBLEMS.noPorts]);
  });

  it('says the synth did not answer, and keeps what was sent for a bug report', async () => {
    const { app, PROBLEMS } = await searched((p) => (p.kiwi.handle = () => []));
    expect([app.status, app.error]).toEqual(['error', PROBLEMS.noAnswer]);
    expect(app.log.some((e) => e.dir === 'out')).toBe(true);
    expect(app.lastOut).toBeGreaterThan(-Infinity);
    expect(app.lastIn).toBe(-Infinity);
  });

  it('drops the message when the demo synth takes over', async () => {
    const { app, PROBLEMS } = await searched((p) => (p.kiwi.handle = () => []));
    expect(app.error).toBe(PROBLEMS.noAnswer);
    await app.connectDemo();
    expect([app.status, app.error]).toEqual(['connected', '']);
  });
});

describe('in the plugin, which keeps the sound with the song', () => {
  const cutoff = PATCH_PARAM_BY_ID.get('vcfCutoff')!;
  const named = (name: string) => renamed(new VirtualKiwi().editBuffer, name);
  const settled = () => new Promise((r) => setTimeout(r, 40));

  /** What the plugin hears, in order: 'NAME read' or 'NAME chosen' for a sound, 'id=value' for a move, 'cmd' and its number for a message. */
  async function hosted(held: Uint8Array | null = null) {
    const t = await connected((p) => {
      p.kiwi.editBuffer = named('ON SYNTH');
      p.kiwi.patches[7] = named('STORED');
      Object.assign(p, { heldSound: async () => held });
    });
    const told: string[] = [];
    t.app.onShownSound((sound, read) => told.push(`${nameOf(sound)} ${read ? 'read' : 'chosen'}`));
    t.app.onMove((id, value) => told.push(`${id}=${value}`));
    t.app.client!.onTraffic((dir, bytes) => void (dir === 'out' && told.push(`cmd ${bytes[7]}`)));
    return { ...t, told };
  }

  it('tells of a loaded patch once it is there', async () => {
    const { app, told } = await hosted();
    await app.loadPatch(7);
    expect(told).toEqual(['cmd 5', 'STORED read']);
  });

  it('tells of an imported sound before sending it', async () => {
    const { app, told } = await hosted();
    await app.auditionPatch(named('IMPORT'));
    expect(told.slice(0, 2)).toEqual(['IMPORT chosen', 'cmd 4']);
  });

  it('says nothing of a patch read for a job', async () => {
    const { app, told } = await hosted();
    await app.exclusive(async () => void (await app.client!.getPatch(7)));
    expect(told).toEqual(['cmd 5']);
  });

  it("tells of a move, but not of a step's own value or the host's automation", async () => {
    const { app, told } = await hosted();
    app.followSettings({ vcfCutoff: 100 });
    app.setStepValues(new Map([['vcfCutoff', 900]]));
    await settled();
    expect(told).toEqual(['cmd 14']);
    app.setStepValues(new Map());
    app.setPatchParam(cutoff, 200);
    await settled();
    expect(told.filter((x) => !x.startsWith('cmd'))).toEqual(['vcfCutoff=200']);
  });

  it("shows the song's sound on connecting, without reading or sending one", async () => {
    const { app, ports } = await hosted(named('SONG'));
    expect(nameOf(app.editBuffer)).toBe('SONG');
    expect(nameOf(ports.kiwi.editBuffer)).toBe('ON SYNTH');
    expect(app.log.filter((e) => e.dir === 'out' && e.text.startsWith('f0 00 21 16 60 03 00 03'))).toEqual([]);
  });

  it("shows the song's sound although the synth's settings did not arrive", async () => {
    const { app } = await connected((p) => {
      const handle = p.kiwi.handle.bind(p.kiwi);
      p.kiwi.handle = (bytes, ...rest) => (bytes[7] === 1 ? [] : handle(bytes, ...rest));
      Object.assign(p, { heldSound: async () => named('SONG') });
    });
    expect(nameOf(app.editBuffer)).toBe('SONG');
  });

  it('shows a sound the host brings, and drops the one it had asked for', async () => {
    const { app, told } = await hosted();
    const loading = app.loadPatch(7);
    app.takeHostSound(named('SONG'));
    await loading;
    await settled();
    expect(nameOf(app.editBuffer)).toBe('SONG');
    expect(told).toEqual(['cmd 5']);
  });

  it('keeps the demo synth and the song apart', async () => {
    const { app, told } = await hosted();
    await app.connectDemo();
    app.setPatchParam(cutoff, 5);
    app.takeHostSound(named('SONG'));
    expect(nameOf(app.editBuffer)).not.toBe('SONG');
    expect(told).toEqual([]);
  });

  it('looks at its own ports first, and at every port once Any is picked', async () => {
    const { app, ports } = await connected((p) => {
      p.outputs.unshift({ id: '14:0', name: 'Through' });
      Object.assign(p, { inUse: async () => ({ input: 'Interface', output: 'Interface' }) });
    });
    expect(ports.opened).toHaveLength(1);
    app.outputId = '';
    app.inputId = '';
    const tried: string[] = [];
    const open = ports.open.bind(ports);
    ports.open = (i, o, e) => (tried.push(o), open(i, o, e));
    await app.connect();
    expect(tried[0]).toBe('14:0');
  });
});

describe('a name the synth cannot show as typed', () => {
  it('loses its accents, and anything else becomes a question mark', async () => {
    const { app } = await connected();
    app.setPatchName('Café ♯1');
    expect(getPatchName(app.editBuffer)).toBe('Cafe ?1');
  });
});

describe('saved settings that are broken', () => {
  it('do not stop the connection', async () => {
    const { app } = await connected(undefined, { 'kiwi106.ports': '{"input":' });
    expect([app.status, app.error]).toEqual(['connected', '']);
  });
});
