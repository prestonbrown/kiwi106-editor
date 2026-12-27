import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DinPacer } from '../../midi/transport';
import { getParam, newPatch, PATCH_PARAM_BY_ID, PATCH_PARAMS } from '../../protocol/patch';
import { Cmd } from '../../protocol/sysex';

// The editor state wired to the virtual synth, checked by what the synth ends up holding.

// Plain sounds, so each test starts from the initial patch's values.
vi.mock('../../midi/demoPatches', () => ({ demoPatches: () => [] }));

let app: typeof import('../../state.svelte').app;
let session: typeof import('./session.svelte').session;
let WriteKey: typeof import('../panel/writeKey.svelte').WriteKey;

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  ({ app } = await import('../../state.svelte'));
  ({ session } = await import('./session.svelte'));
  ({ WriteKey } = await import('../panel/writeKey.svelte'));
});

const held = (id: string) => getParam(app.demoSynth!.editBuffer, PATCH_PARAM_BY_ID.get(id)!);
const QUIET_MS = 25;
/** Checks the synth once messages stop arriving, so a value on its way through is never taken for the result. */
async function becomes(id: string, want: number) {
  const { received } = app.demoSynth!;
  let seen: number;
  do {
    seen = received.length;
    await new Promise((r) => setTimeout(r, QUIET_MS));
  } while (received.length !== seen);
  expect(held(id)).toBe(want);
}

beforeEach(async () => {
  app.disconnect();
  await app.auditionPatch(newPatch('Before'));
  await app.connectDemo();
  session.clear();
  session.follow();
});

const inEditor = (id: string) => getParam(app.editBuffer, PATCH_PARAM_BY_ID.get(id)!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function quiet() {
  const { received } = app.demoSynth!;
  let seen: number;
  do {
    seen = received.length;
    await wait(QUIET_MS * 3);
  } while (received.length !== seen);
}
/** Makes the virtual synth take as long as a MIDI cable does. */
function cable() {
  const t = app.client!.transport;
  const pacer = new DinPacer();
  const send = t.send.bind(t);
  t.send = (b) => {
    pacer.sent(b.length);
    send(b);
  };
  t.drain = () => pacer.drain();
}
/** Makes the virtual synth ignore requests for stored patches. */
function deaf() {
  const kiwi = app.demoSynth!;
  const handle = kiwi.handle.bind(kiwi);
  kiwi.handle = (b) => (b[7] === Cmd.RequestPatch ? [] : handle(b));
}
const sentCommands = () => app.demoSynth!.received.map((b) => b[7]);
const stores = () => sentCommands().filter((c) => c === Cmd.Patch).length;

describe('editing in the modern view', () => {
  it('undoes and redoes on the synth', async () => {
    session.edit('vcfCutoff', 1200);
    await becomes('vcfCutoff', 1200);
    session.undo();
    await becomes('vcfCutoff', 4095);
    session.redo();
    await becomes('vcfCutoff', 1200);
  });

  it('undoes a switch the synth only takes with a whole patch', async () => {
    session.edit('arpEnable', 1);
    await becomes('arpEnable', 1);
    app.demoSynth!.received.length = 0;
    session.undo();
    await becomes('arpEnable', 0);
    expect(sentCommands()).toContain(Cmd.PatchEditBuffer);
  });

  it('copies an envelope to the other one, in one undo step', async () => {
    session.editAll({ env1Attack: 11, env1Decay: 22, env1Sustain: 33, env1Release: 44 }, 'setup');
    session.copySection('env', 1);
    for (const [id, want] of [['env2Attack', 11], ['env2Decay', 22], ['env2Sustain', 33], ['env2Release', 44]] as const) await becomes(id, want);
    session.undo();
    await becomes('env2Attack', 0);
    await becomes('env2Sustain', 4095);
    expect(held('env1Attack')).toBe(11);
  });

  it('compares with the sound as loaded, and keeps edits on both sides', async () => {
    session.edit('vcfCutoff', 1000);
    await becomes('vcfCutoff', 1000);
    session.compare('b');
    await becomes('vcfCutoff', 4095);
    session.edit('subLevel', 700);
    session.compare('a');
    await becomes('vcfCutoff', 1000);
    await becomes('subLevel', 0);
    session.compare('b');
    await becomes('subLevel', 700);
  });

  it('undoes only the side being heard', async () => {
    session.edit('vcfCutoff', 1000);
    await becomes('vcfCutoff', 1000);
    session.compare('b');
    expect(session.canUndo).toBe(false);
    session.edit('subLevel', 2000);
    session.compare('a');
    await becomes('vcfCutoff', 1000);
    session.undo();
    await becomes('vcfCutoff', 4095);
    session.compare('b');
    await becomes('subLevel', 2000);
  });

  it('starts the marks and both sides over when another patch loads', async () => {
    session.edit('vcfCutoff', 1000);
    await app.loadPatch(3);
    expect(session.changed('vcfCutoff')).toBe(false);
    session.compare('b');
    await becomes('vcfCutoff', 4095);
    expect(session.canRedo).toBe(false);
  });

  it('marks what differs from the loaded sound', () => {
    expect(session.changed('vcfCutoff')).toBe(false);
    session.edit('vcfCutoff', 1000);
    expect(session.changed('vcfCutoff')).toBe(true);
    session.edit('vcfCutoff', 4095);
    expect(session.changed('vcfCutoff')).toBe(false);
  });

  it('puts EDITED out when undo reaches the loaded sound, and only then', async () => {
    await app.loadPatch(5);
    session.follow();
    session.edit('vcfCutoff', 1000);
    session.edit('subLevel', 50);
    session.undo();
    expect(app.dirty).toBe(true);
    session.undo();
    expect(app.dirty).toBe(false);
    session.redo();
    expect(app.dirty).toBe(true);
  });

  it('keeps EDITED on when the patch was renamed or already edited', async () => {
    await app.loadPatch(5);
    session.follow();
    app.setPatchName('Other');
    session.edit('vcfCutoff', 1000);
    session.undo();
    expect(app.dirty).toBe(true);

    await app.auditionPatch(app.editBuffer);
    session.follow();
    session.edit('vcfCutoff', 1000);
    session.undo();
    expect(app.dirty).toBe(true);
  });

  it('keeps EDITED on when the sound was stored in between', async () => {
    await app.loadPatch(5);
    session.follow();
    session.edit('vcfCutoff', 1000);
    await app.storeEditBuffer(5);
    session.undo();
    expect(app.dirty).toBe(true);
  });
});

/** Every setting the synth holds that differs from the editor's. */
const astray = () => PATCH_PARAMS.filter((p) => getParam(app.editBuffer, p) !== getParam(app.demoSynth!.editBuffer, p)).map((p) => p.id);
function manyEdits() {
  for (const p of PATCH_PARAMS.filter((p) => p.kind === 'u12').slice(0, 20)) session.edit(p.id, 1234);
}

describe('settings waiting to be sent', () => {
  it('never reach a patch loaded after them', async () => {
    await app.loadPatch(0);
    manyEdits();
    await quiet();
    session.compare('b');
    await quiet();
    cable();
    session.compare('a');
    await wait(10);
    await app.loadPatch(1);
    await quiet();
    expect(astray()).toEqual([]);
  });

  it('include none made while another patch is on its way', async () => {
    cable();
    const loading = app.loadPatch(1);
    session.edit('vcfCutoff', 1000);
    await loading;
    await quiet();
    expect(astray()).toEqual([]);
  });

  it('never reach a patch auditioned after them', async () => {
    cable();
    manyEdits();
    await app.auditionPatch(newPatch('Other'));
    await quiet();
    expect(astray()).toEqual([]);
  });

  it('are still sent when the load they waited for fails', async () => {
    deaf();
    const loading = app.loadPatch(1).catch(() => {});
    session.edit('vcfCutoff', 1000);
    await loading;
    await becomes('vcfCutoff', 1000);
  }, 10000);

  it('are not kept from a time with no connection', async () => {
    app.disconnect();
    session.edit('vcfCutoff', 1000);
    await app.connectDemo();
    session.edit('subLevel', 5);
    await quiet();
    expect(astray()).toEqual([]);
  });
});

describe('writing', () => {
  const armedFor = 450;

  it('stores on the second press only, and not on a double-click', async () => {
    await app.loadPatch(2);
    const key = new WriteKey();
    expect(await key.press()).toBe(false);
    expect(await key.press()).toBe(false);
    expect(stores()).toBe(0);
    await wait(armedFor);
    expect(await key.press()).toBe(true);
    expect(stores()).toBe(1);
  });

  it('asks again once another patch is showing', async () => {
    await app.loadPatch(2);
    const key = new WriteKey();
    await key.press();
    await app.loadPatch(3);
    expect(key.armed).toBe(false);
    await wait(armedFor);
    expect(await key.press()).toBe(false);
    expect(stores()).toBe(0);
  });

  it('stores nothing while a patch is on its way', async () => {
    await app.loadPatch(2);
    const key = new WriteKey();
    await key.press();
    await wait(armedFor);
    deaf();
    const loading = app.loadPatch(3).catch(() => {});
    expect(await key.press()).toBe(false);
    await loading;
    expect(stores()).toBe(0);
  }, 10000);

  it('leaves an edit made during the write marked, and not part of the stored sound', async () => {
    await app.loadPatch(5);
    session.edit('vcfCutoff', 1000);
    await quiet();
    cable();
    const writing = app.storeEditBuffer(5);
    session.edit('vcfCutoff', 2222);
    await writing;
    expect(app.dirty).toBe(true);
    expect(session.changed('vcfCutoff')).toBe(true);
    expect(session.loadedValue('vcfCutoff')).toBe(1000);
    expect(getParam(app.library[5]!, PATCH_PARAM_BY_ID.get('vcfCutoff')!)).toBe(1000);
    await becomes('vcfCutoff', 2222);
  });

  it('makes the stored sound the one EDITED is measured against', async () => {
    await app.auditionPatch(newPatch('From a file'));
    await app.storeEditBuffer(7);
    session.edit('vcfCutoff', 1000);
    session.undo();
    expect(app.dirty).toBe(false);
  });
});

describe('one undo, one gesture', () => {
  it('keeps a drag apart from the step before it', () => {
    session.edit('subLevel', 410);
    session.edit('hpf', 1, 1);
    session.undo();
    expect([inEditor('hpf'), inEditor('subLevel')]).toEqual([0, 410]);
  });

  it('keeps it apart also when the drag passes back over its start', () => {
    session.edit('subLevel', 410);
    session.edit('vcfCutoff', 3000, 2);
    session.edit('vcfCutoff', 4095, 2);
    session.edit('vcfCutoff', 2000, 2);
    session.undo();
    expect([inEditor('vcfCutoff'), inEditor('subLevel')]).toEqual([4095, 410]);
  });

  it('keeps each of two fingers to its own step', () => {
    session.edit('vcfCutoff', 3000, 3);
    session.edit('subLevel', 100, 4);
    session.edit('vcfCutoff', 2000, 3);
    session.undo();
    expect([inEditor('vcfCutoff'), inEditor('subLevel')]).toEqual([2000, 0]);
  });

  it('takes in settings changed in another view', () => {
    session.edit('vcfCutoff', 1000);
    app.setPatchParam(PATCH_PARAM_BY_ID.get('vcfCutoff')!, 3000);
    session.undo();
    expect(inEditor('vcfCutoff')).toBe(1000);
    session.undo();
    expect(inEditor('vcfCutoff')).toBe(4095);
    session.redo();
    session.redo();
    expect(inEditor('vcfCutoff')).toBe(3000);
  });
});

describe('unsaved edits and loading', () => {
  it('come back with their patch number on undo, and redo goes forward again', async () => {
    await app.loadPatch(0);
    session.edit('vcfCutoff', 1000);
    await app.loadPatch(1);
    await app.loadPatch(2);
    expect(app.dirty).toBe(false);
    session.undo();
    expect([app.currentIndex, inEditor('vcfCutoff'), app.dirty]).toEqual([0, 1000, true]);
    expect(session.changed('vcfCutoff')).toBe(true);
    await becomes('vcfCutoff', 1000);
    expect(astray()).toEqual([]);
    session.redo();
    expect([app.currentIndex, app.dirty]).toEqual([2, false]);
    await becomes('vcfCutoff', 4095);
    session.undo();
    session.undo();
    expect([inEditor('vcfCutoff'), app.dirty]).toEqual([4095, false]);
  });

  it('are not offered back after a clean sound', async () => {
    await app.loadPatch(0);
    await app.loadPatch(1);
    expect(session.canUndo).toBe(false);
  });

  it('keep EDITED on while side B is heard, and come back after a load from there', async () => {
    await app.loadPatch(0);
    session.edit('vcfCutoff', 1000);
    session.compare('b');
    expect(app.dirty).toBe(true);
    await app.loadPatch(1);
    session.undo();
    expect([app.currentIndex, session.side, app.dirty]).toEqual([0, 'b', true]);
    session.compare('a');
    expect(inEditor('vcfCutoff')).toBe(1000);
  });

  it('keep EDITED on after side B is written over the patch', async () => {
    await app.loadPatch(0);
    session.edit('vcfCutoff', 1000);
    session.compare('b');
    await app.storeEditBuffer(0);
    expect(app.dirty).toBe(true);
    session.compare('a');
    await app.storeEditBuffer(0);
    expect(app.dirty).toBe(false);
  });

  it('count as gone once side B is copied over them', async () => {
    await app.loadPatch(0);
    session.edit('vcfCutoff', 1000);
    session.compare('b');
    session.copyAcross();
    expect(app.dirty).toBe(false);
  });

  it('keeps no undo for a side another was copied over', () => {
    session.edit('vcfCutoff', 1000);
    session.compare('b');
    session.edit('subLevel', 5);
    session.copyAcross();
    session.compare('a');
    expect(session.canUndo).toBe(false);
  });

  it('keep their undo steps when the reloaded sound is the same one', async () => {
    session.edit('vcfCutoff', 1000);
    await quiet();
    await app.loadEditBuffer();
    expect([app.dirty, session.canUndo, session.changed('vcfCutoff')]).toEqual([true, true, true]);
  });
});

describe('replacing the connection', () => {
  it('ends a held note on the old one first', async () => {
    const t = app.client!.transport;
    const sent: number[][] = [];
    const send = t.send.bind(t);
    t.send = (b) => {
      sent.push([...b]);
      send(b);
    };
    app.noteOn(60);
    await app.connectDemo();
    expect(sent).toEqual([[0x90, 60, 100], [0x80, 60, 0]]);
  });
});
