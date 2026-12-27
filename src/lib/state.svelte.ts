// App-wide state: the connection, and the editor's copies of the synth's buffers.

import { PROTECT_ON, verifiedWrite, whyNotStored, writeBackup, type Written } from './midi/backup';
import { demoPatches } from './midi/demoPatches';
import { accessFailure, lacksMidi, type MidiAccess, PROBLEMS } from './connection';
import { KiwiClient } from './midi/client';
import { ClockRelay } from './midi/clock';
import { evenTicks, tempoBpm, TICKS_PER_BEAT } from './protocol/timing';
import { follow, type MidiPorts, openMidiPorts } from './midi/ports';
import { type EditBuffers, NOT_PUT_BACK, readStoredNames, restoreEditBuffers, sameBytes, saveEditBuffers, type SlotKind, SLOT_PARAM } from './midi/slotNames';
import { SimTransport, VirtualKiwi } from './midi/simulator';
import { PortGoneError, type Transport } from './midi/transport';
import { emptyBackup } from './protocol/backup';
import { GLOBAL_PARAM_BY_ID, GLOBAL_SIZE } from './protocol/global';
import { getParam, newPatch, PATCH_COUNT, PATCH_PARAM_BY_ID, type ParamDef, paramMessageData, patchLocation, setParam } from './protocol/patch';
import { SLOT_COUNT } from './protocol/sequence';
import type { InquiryReply } from './protocol/sysex';

export type ConnStatus = 'idle' | 'searching' | 'connected' | 'error';

export interface LogEntry {
  at: number;
  dir: 'in' | 'out' | 'note';
  text: string;
}

const PORTAMENTO = PATCH_PARAM_BY_ID.get('portamento')!;
const PORTAMENTO_RATE = PATCH_PARAM_BY_ID.get('portamentoRate')!;
/** Sent singly, these change the stored value but the synth keeps playing as before; a whole patch takes effect. */
const NEEDS_WHOLE_PATCH: ReadonlySet<string> = new Set(['arpEnable', 'seqEnable', 'patternEnable', 'hold']);
const ARP_ENABLE = PATCH_PARAM_BY_ID.get('arpEnable')!;
const ARP_DIVIDE = PATCH_PARAM_BY_ID.get('arpClockDivide')!;
const DEFAULT_PORTAMENTO_RATE = 700;
const LOG_LIMIT = 500;
const PORT_PREF_KEY = 'kiwi106.ports';
const CLOCK_KEY = 'kiwi106.clockFrom';
const CLOCK_INTERNAL = 0;
const CLOCK_MIDI = 1;
const CLOCK_CHECK_MS = 500;
const SLOT_OFFSETS = Object.values(SLOT_PARAM).map((id) => PATCH_PARAM_BY_ID.get(id)!.offset);

/** Slot numbers a failed WRITE ALL names on screen; the rest are counted. */
const SLOTS_NAMED = 6;

function slotList(indexes: number[]): string {
  const named = indexes.slice(0, SLOTS_NAMED).map((i) => {
    const at = patchLocation(i);
    return `${at.group}-${at.bank}${at.patch}`;
  });
  const more = indexes.length - named.length;
  return named.join(', ') + (more ? ` and ${more} more` : '');
}

const noStoredNames = (): Record<SlotKind, (string | null)[]> => ({
  pattern: Array(SLOT_COUNT).fill(null),
  sequence: Array(SLOT_COUNT).fill(null),
});

function hex(bytes: Uint8Array, max = 48): string {
  const parts = Array.from(bytes.subarray(0, max), (b) => b.toString(16).padStart(2, '0'));
  return parts.join(' ') + (bytes.length > max ? ` … (${bytes.length} bytes)` : '');
}

function time(at: number): string {
  const d = new Date(performance.timeOrigin + at);
  return d.toLocaleTimeString(undefined, { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

export function logTime(e: LogEntry): string {
  return time(e.at);
}

/** The edit buffer as it was when another sound took its place. */
export interface LeftSound {
  buffer: Uint8Array;
  index: number | null;
  dirty: boolean;
}

/** What the synth's pattern and sequence memory hold now. */
export interface LoadedSlots {
  sequence?: Uint8Array;
  pattern?: Uint8Array;
}

/** Where a sound that takes over the screen comes from: the synth's memory, the person, or the plugin's host. */
type SoundSource = 'synth' | 'person' | 'host';

class AppState {
  status = $state<ConnStatus>('idle');
  error = $state('');
  device = $state<InquiryReply | null>(null);
  transportName = $state('');
  demo = $state(false);
  /** The virtual synth in demo mode, for its sound. */
  demoSynth: VirtualKiwi | null = null;
  inputs = $state<{ id: string; name: string }[]>([]);
  outputs = $state<{ id: string; name: string }[]>([]);
  inputId = $state('');
  outputId = $state('');
  /** Another copy of the plugin plays the same synth. */
  synthShared = $state(false);
  midiAccess = $state<MidiAccess>(lacksMidi() ? 'unavailable' : 'unasked');
  /** When the latest message went each way, on performance.now()'s clock. Read on a timer. */
  lastIn = -Infinity;
  lastOut = -Infinity;

  /** Bumped whenever a buffer changes in place, since Svelte cannot see Uint8Array writes. */
  rev = $state(0);
  editBuffer: Uint8Array = newPatch();
  globals: Uint8Array = new Uint8Array(GLOBAL_SIZE);
  globalsLoaded = $state(false);
  library: (Uint8Array | null)[] = $state.raw(Array(PATCH_COUNT).fill(null));
  /** Patches imported from a file and not yet written to the synth, by slot. They outlast a connection. */
  pending = $state.raw<ReadonlyMap<number, Uint8Array>>(new Map());
  /** A long job was cut off with unsaved edits on screen; the next synth is sent them, not read. */
  private unsentSound = false;
  /** Memory index of the patch last loaded into the edit buffer, if known. */
  currentIndex = $state<number | null>(null);
  dirty = $state(false);
  /**
   * Actions under way during which the synth's sound is not, or will not stay, the one on screen: loads,
   * sequence imports, long jobs, and anything waiting for a name read. Settings wait, and nothing is
   * stored or read for names, meanwhile.
   */
  loading = $state(0);
  /** Long jobs under way. Loads and auditions are ignored meanwhile. */
  private jobs = $state(0);
  /** Single patches being stored and checked. */
  private storing = $state(0);
  /** Counts auditions, so that a sound asked for before the latest one is ignored. */
  private auditions = 0;
  private soundListeners = new Set<(left: LeftSound) => void>();
  private shownListeners = new Set<(sound: Uint8Array, readFromSynth: boolean) => void>();
  private moveListeners = new Set<(id: string, value: number) => void>();
  private storedListeners = new Set<(sound: Uint8Array) => void>();
  private slotListeners = new Set<(loaded: LoadedSlots | null) => void>();
  private trackNotes = new Set<number>();
  private playedListeners = new Set<(note: number, on: boolean) => void>();
  private noteListeners = new Set<(note: number, on: boolean, at: number, channel: number) => void>();
  /** The keys held down, with the channel each was played on. */
  private heldNotes = new Map<number, number>();

  /** Names of the stored patterns and sequences, slot 1 first; null until read. */
  storedNames = $state.raw(noStoredNames());
  /** Slots done while all names are being read; null otherwise. */
  namesProgress = $state<number | null>(null);
  /** The edit buffers from before a name read, until the synth is known to hold them again. */
  savedBuffers = $state.raw<(EditBuffers & { synth: string }) | null>(null);
  /** A name read or a restore under way; anything that replaces an edit buffer waits for it. */
  private namesJob: Promise<void> | null = null;
  private namesCanceled = false;
  /** Reconnect or Demo is waiting for the edit buffers to go back. */
  waiting = $state(false);

  /** Name of the MIDI input whose clock drives the synth; empty when it keeps its own time. */
  clockFrom = $state(localStorage.getItem(CLOCK_KEY) ?? '');
  clockRunning = $state(false);
  clockBpm = $state<number | null>(null);
  /** On for the first half of each beat. */
  clockBeat = $state(false);
  private stopClock: (() => void) | null = null;
  /** The named clock source is not there; listen when a port by that name appears. */
  private clockMissing = false;
  private lastPortamentoRate = DEFAULT_PORTAMENTO_RATE;

  /** The tempo things keep time by: the clock source's while one is heard, else the settings'. */
  get bpm(): number {
    void this.rev;
    if (this.clockFrom && this.clockBpm) return this.clockBpm;
    return tempoBpm(this.editBuffer, this.globals);
  }

  log = $state.raw<LogEntry[]>([]);
  client = $state.raw<KiwiClient | null>(null);
  /** Counts disconnects, so that a search can tell it has been overtaken. */
  private attempt = 0;
  /** Names of the chosen ports that are not there just now. */
  private inputAway = '';
  private outputAway = '';
  private midi: MidiPorts | null = null;
  /** The remembered ports have been chosen once, so that Any stays Any when picked after that. */
  private portsRecalled = false;
  private opening: Promise<MidiPorts> | null = null;
  private pendingParams = new Map<number, [number, number, number]>();
  private pendingBuffer = false;
  /** Settings the synth has for the step being played, in place of the sound's own. */
  private stepValues: ReadonlyMap<string, number> = new Map();
  /** Step values that may still be on the real synth after the connection went, with the sound's own. */
  private stranded = new Map<string, { step: number; own: number }>();
  /** The connection a round of sending is under way on. */
  private flushing: KiwiClient | null = null;

  note(text: string): void {
    this.pushLog({ at: performance.now(), dir: 'note', text });
  }

  private pushLog(e: LogEntry): void {
    const next = this.log.length >= LOG_LIMIT ? this.log.slice(-LOG_LIMIT + 1) : this.log.slice();
    next.push(e);
    this.log = next;
  }

  touch(): void {
    this.rev++;
  }

  /** Calls `listener` after another sound has taken over the edit buffer. */
  onSound(listener: (left: LeftSound) => void): void {
    this.soundListeners.add(listener);
  }

  /**
   * Calls `listener` with each sound that becomes the connected synth's own: loaded, read again, imported or renamed.
   * Sounds read for their names or for a backup, and the demo's, are not told. It comes before any message that sends it.
   */
  onShownSound(listener: (sound: Uint8Array, readFromSynth: boolean) => void): void {
    this.shownListeners.add(listener);
  }

  /** Calls `listener` with each setting a person moves on the connected synth, before the message that sends it. */
  onMove(listener: (id: string, value: number) => void): void {
    this.moveListeners.add(listener);
  }

  private get onRealSynth(): boolean {
    return this.client !== null && !this.demo;
  }

  private tellShown(readFromSynth: boolean): void {
    if (this.onRealSynth) for (const l of this.shownListeners) l(this.editBuffer, readFromSynth);
  }

  /** Calls `listener` with the sound just stored from the edit buffer. */
  onStored(listener: (sound: Uint8Array) => void): void {
    this.storedListeners.add(listener);
  }

  /** Calls back when something else has replaced the pattern or sequence in the synth's memory; null if it is not known with what. */
  onSlotsLoaded(listener: (loaded: LoadedSlots | null) => void): void {
    this.slotListeners.add(listener);
  }

  /** Calls back for each note the editor, or the host's track in the plugin, plays on the synth. */
  onPlayedNote(listener: (note: number, on: boolean) => void): void {
    this.playedListeners.add(listener);
  }

  /** Calls back for each note the synth sends, from its keys or its sequencer. */
  onSynthNote(listener: (note: number, on: boolean, at: number, channel: number) => void): void {
    this.noteListeners.add(listener);
  }

  private slotsLoaded(loaded: LoadedSlots | null = null): void {
    for (const l of this.slotListeners) l(loaded);
  }

  /**
   * Runs a transfer of the synth's pattern or sequence memory, after any name read has put it back.
   * Undefined if a long job is under way or the connection changed.
   */
  async slotTransfer<T>(work: (client: KiwiClient) => Promise<T>): Promise<T | undefined> {
    const client = this.client;
    if (!client || this.jobRunning) return undefined;
    const result = await this.afterNames(client, () => work(client));
    return this.client === client ? result : undefined;
  }

  /** `slot` counts from 0. */
  slotStored(kind: SlotKind, slot: number, name: string): void {
    this.storedNames = { ...this.storedNames, [kind]: this.storedNames[kind].with(slot, name) };
  }

  // ---- Ports ------------------------------------------------------------------------------

  async listPorts(): Promise<void> {
    try {
      this.midi ??= await (this.opening ??= this.openPorts());
      await this.refreshPorts(this.midi);
      this.midiAccess = 'ready';
    } catch (e) {
      const why = accessFailure(e, lacksMidi());
      this.midiAccess = why.access;
      this.fail(new Error(why.message));
      return;
    }
    if (this.portsRecalled) return;
    const saved = (await this.midi.inUse?.()) ?? JSON.parse(localStorage.getItem(PORT_PREF_KEY) ?? 'null');
    if (saved) {
      this.inputId ||= this.inputs.find((p) => p.name === saved.input)?.id ?? '';
      this.outputId ||= this.outputs.find((p) => p.name === saved.output)?.id ?? '';
      this.portsRecalled = !!this.inputId && !!this.outputId;
    }
  }

  private async openPorts(): Promise<MidiPorts> {
    try {
      const midi = await openMidiPorts();
      midi.onChange(() => void this.portsChanged(midi).catch((e) => this.fail(e)));
      return midi;
    } catch (e) {
      this.opening = null;
      throw e;
    }
  }

  private async portsChanged(midi: MidiPorts): Promise<void> {
    await this.refreshPorts(midi);
    const back = this.inputs.some((p) => p.name === this.clockFrom && p.id !== this.inputId);
    if (this.clockMissing && this.client && back) this.setClockFrom(this.clockFrom);
  }

  private async refreshPorts(midi: MidiPorts): Promise<void> {
    const { inputs, outputs } = await midi.list();
    ({ id: this.inputId, away: this.inputAway } = follow({ id: this.inputId, away: this.inputAway }, this.inputs, inputs));
    ({ id: this.outputId, away: this.outputAway } = follow({ id: this.outputId, away: this.outputAway }, this.outputs, outputs));
    this.inputs = inputs;
    this.outputs = outputs;
  }

  /** Tries the chosen pair, or every input/output pair, until a Kiwi-106 answers. */
  async connect(): Promise<void> {
    // A job's patch loads would be taken for the sound being edited.
    if (this.synthBusy) return;
    // The edit buffers go back while the port is still open.
    if (this.namesJob) await this.putBackNames();
    this.disconnect();
    const attempt = this.attempt;
    this.status = 'searching';
    this.error = '';
    await this.listPorts();
    const midi = this.midi;
    if (!midi || attempt !== this.attempt) return;
    const ins = this.inputs.filter((p) => !this.inputId || p.id === this.inputId);
    const outs = this.outputs.filter((p) => !this.outputId || p.id === this.outputId);
    if (!ins.length || !outs.length) {
      // Nothing was asked of a synth, so this is not a failed search.
      this.status = 'idle';
      this.error = PROBLEMS.noPorts;
      return;
    }
    let unopened = '';
    for (const output of outs) {
      for (const input of ins) {
        this.note(`Looking for a Kiwi-106 on ${output.name} → ${input.name}`);
        let client: KiwiClient | null = null;
        // A pair that is only being tried stays quiet: its failure is just "no answer".
        const onError = (e: Error) => {
          if (!client || this.client !== client) return;
          // Nothing more can reach the synth, so this is no longer a connection.
          if (e instanceof PortGoneError) this.disconnect();
          this.fail(e);
        };
        let transport: Transport;
        try {
          transport = await midi.open(input.id, output.id, onError);
        } catch (e) {
          if (attempt !== this.attempt) return;
          unopened = e instanceof Error ? e.message : String(e);
          this.note(unopened);
          continue;
        }
        if (attempt !== this.attempt) return transport.close();
        client = new KiwiClient(transport);
        this.watch(client);
        try {
          const reply = await client.inquire(800);
          if (attempt !== this.attempt) return client.close();
          this.inputId = input.id;
          this.outputId = output.id;
          localStorage.setItem(PORT_PREF_KEY, JSON.stringify({ input: input.name, output: output.name }));
          await this.attach(client, reply, output.name);
          return;
        } catch {
          client.close();
          if (attempt !== this.attempt) return;
        }
      }
    }
    this.status = 'error';
    this.error = PROBLEMS.noAnswer;
    if (unopened) this.error += ` (${unopened})`;
  }

  async connectDemo(): Promise<void> {
    if (this.synthBusy) return;
    if (this.namesJob) await this.putBackNames();
    this.disconnect();
    this.error = '';
    // The demo's sound takes the place of the one on screen.
    this.unsentSound = false;
    const attempt = this.attempt;
    const kiwi = new VirtualKiwi();
    // One filter far enough out for the diagnostics page to find
    kiwi.faults = { dead: [], filterCents: [0, 6, -9, 70, -4, 8] };
    demoPatches().forEach((sound, i) => (kiwi.patches[i] = sound));
    kiwi.editBuffer = kiwi.patches[0].slice();
    const client = new KiwiClient(new SimTransport(kiwi), { writeGapMs: 0 });
    this.watch(client);
    const patch = kiwi.editBuffer.slice();
    setParam(patch, PATCH_PARAM_BY_ID.get(SLOT_PARAM.pattern)!, 2);
    setParam(patch, PATCH_PARAM_BY_ID.get(SLOT_PARAM.sequence)!, 1);
    kiwi.editBuffer = patch;
    this.demoSynth = kiwi;
    this.demo = true;
    const reply = await client.inquire();
    if (attempt !== this.attempt) return client.close();
    await this.attach(client, reply, 'Virtual Kiwi-106');
  }

  private heard(dir: 'in' | 'out'): void {
    if (dir === 'in') this.lastIn = performance.now();
    else this.lastOut = performance.now();
  }

  private watch(client: KiwiClient): void {
    client.onTraffic((dir, bytes, at) => {
      this.heard(dir);
      this.pushLog({ at, dir, text: hex(bytes) });
      const kind = bytes[0] & 0xf0;
      if (dir === 'in' && (kind === 0x90 || kind === 0x80)) for (const l of this.noteListeners) l(bytes[1], kind === 0x90 && bytes[2] > 0, at, bytes[0] & 0x0f);
    });
  }

  /** Notes, bends and clock ticks, which go round the client's queue. */
  private play(client: KiwiClient, bytes: Uint8Array): void {
    this.heard('out');
    client.transport.send(bytes);
  }

  private async attach(client: KiwiClient, reply: InquiryReply, name: string): Promise<void> {
    this.client = client;
    this.device = reply;
    this.transportName = name;
    this.status = 'connected';
    this.note(`Connected: Kiwi-106 program v${reply.programVersion}, bootloader v${reply.bootloaderVersion} build ${reply.build}, device ID ${reply.deviceId + 1}`);
    try {
      // The plugin has its sound at hand, so it shows even if the synth misses a question.
      const held = !this.unsentSound && (await this.takeHeldSound(client));
      await this.loadGlobals();
      if (this.unsentSound && !this.demo) {
        this.tellShown(false);
        await client.sendEditBuffer(this.sounding());
        this.unsentSound = false;
      } else if (!held) await this.loadEditBuffer(false);
    } catch (e) {
      this.failFrom(client, e);
    }
    if (this.client !== client) return;
    if (this.clockFrom && !this.demo) this.setClockFrom(this.clockFrom);
  }

  /** In the plugin, the song's sound is on the synth already or on its way there. False when there is none. */
  private async takeHeldSound(client: KiwiClient): Promise<boolean> {
    const held = this.demo ? null : await this.midi?.heldSound?.();
    if (!held || this.client !== client) return false;
    this.takeHostSound(held);
    return true;
  }

  /** Shows a sound the plugin's host has brought. The plugin sends it to the synth, so nothing is sent from here. */
  takeHostSound(sound: Uint8Array): void {
    if (!this.onRealSynth) return;
    // A sound asked for earlier is older.
    this.auditions++;
    this.dropPending();
    this.stranded.clear();
    if (!sameBytes(sound, this.editBuffer)) this.replaceSound(sound, null, false, 'host');
  }

  // ---- Imported patches --------------------------------------------------------------------

  /** What a library slot shows: the imported patch waiting to be written, or the one read. */
  patchAt(index: number): Uint8Array | null {
    return this.pending.get(index) ?? this.library[index];
  }

  /** False, and nothing taken, while an earlier import still waits: WRITE ALL would write both. */
  importPatches(patches: ReadonlyMap<number, Uint8Array>): boolean {
    if (!patches.size) return true;
    if (this.pending.size) return false;
    this.pending = new Map(patches);
    return true;
  }

  dropImport(index: number): void {
    if (!this.pending.has(index)) return;
    const next = new Map(this.pending);
    next.delete(index);
    this.pending = next;
  }

  discardImports(): void {
    this.pending = new Map();
  }

  // ---- Clock ------------------------------------------------------------------------------

  /** Runs the synth from the clock arriving at the named input, or from its own clock when empty. */
  setClockFrom(name: string): void {
    this.stopClock?.();
    this.clockMissing = false;
    this.clockFrom = name;
    localStorage.setItem(CLOCK_KEY, name);
    const source = GLOBAL_PARAM_BY_ID.get('clockSource')!;
    if (!name) {
      this.setGlobalParam(source, CLOCK_INTERNAL);
      return;
    }
    const client = this.client;
    const midi = this.midi;
    const input = this.inputs.find((p) => p.name === name && p.id !== this.inputId);
    if (!client || !midi) return;
    if (!input) {
      this.clockMissing = true;
      return;
    }
    this.setGlobalParam(source, CLOCK_MIDI);

    const relay = new ClockRelay((bytes) => this.play(client, bytes));
    let heard = 0;
    const show = () => {
      this.clockBpm = performance.now() - heard < CLOCK_CHECK_MS ? relay.bpm : null;
      this.clockRunning = relay.running && this.clockBpm !== null;
      if (!this.clockRunning) this.clockBeat = false;
    };
    const receive = (bytes: Uint8Array, at: number) => {
      relay.handle(bytes, at);
      if (bytes[0] !== 0xf8) return;
      heard = performance.now();
      const step = relay.count % TICKS_PER_BEAT;
      if (relay.running && (step === 0 || step === TICKS_PER_BEAT / 2)) this.clockBeat = step === 0;
    };
    const stopNotes = client.transport.onMessage((bytes, at) => {
      if ((bytes[0] & 0xf0) !== 0x90 || !bytes[2] || !getParam(this.editBuffer, ARP_ENABLE)) return;
      const step = evenTicks(getParam(this.editBuffer, ARP_DIVIDE));
      if (step) relay.arpNote(at, step);
    });
    const timer = setInterval(show, CLOCK_CHECK_MS / 2);
    const stopSource = midi.listen(input.id, receive, (e) => {
      if (!(e instanceof PortGoneError)) return this.fail(e);
      this.clockMissing = true;
      this.note(`Clock source ${name} disconnected`);
    });
    this.stopClock = () => {
      clearInterval(timer);
      stopNotes();
      stopSource();
      this.stopClock = null;
      this.clockRunning = this.clockBeat = false;
      this.clockBpm = null;
    };
  }

  disconnect(): void {
    this.attempt++;
    this.stopClock?.();
    // The next connection looks for the clock source itself, and the demo has none.
    this.clockMissing = false;
    this.releaseNotes();
    this.dropPending();
    if ((this.jobs > 0 || this.storing > 0) && this.dirty && !this.demo) this.unsentSound = true;
    // What was read belongs to the synth that is going.
    this.leaveStepValues();
    this.library = Array(PATCH_COUNT).fill(null);
    this.globalsLoaded = false;
    this.loading = 0;
    this.jobs = 0;
    this.storing = 0;
    this.client?.close();
    this.client = null;
    this.namesJob = null;
    this.namesProgress = null;
    this.storedNames = noStoredNames();
    this.device = null;
    this.demo = false;
    this.status = 'idle';
  }

  private leaveStepValues(): void {
    for (const [id, step] of this.stepValues) {
      const def = PATCH_PARAM_BY_ID.get(id)!;
      if (!this.demo) this.stranded.set(id, { step, own: getParam(this.editBuffer, def) });
      try {
        this.client?.setPatchParamNow(paramMessageData(this.editBuffer, def));
      } catch {
        // The port has gone: the value is taken back on the next connection.
      }
    }
    this.stepValues = new Map();
  }

  fail(e: unknown): void {
    this.status = this.client ? 'connected' : 'error';
    this.error = e instanceof Error ? e.message : String(e);
    this.note(`Error: ${this.error}`);
  }

  /** A failure on a connection since closed or replaced is no news. */
  private failFrom(client: KiwiClient, e: unknown): void {
    if (this.client === client) this.fail(e);
  }

  // ---- Buffers ----------------------------------------------------------------------------

  async loadGlobals(): Promise<void> {
    if (!this.client) return;
    this.globals = await this.client.getGlobals();
    this.globalsLoaded = true;
    this.touch();
  }

  /** A step value left on the synth when the connection went is not part of its sound. */
  private takeBackStranded(sound: Uint8Array): void {
    for (const [id, { step, own }] of this.stranded) {
      const def = PATCH_PARAM_BY_ID.get(id)!;
      if (getParam(sound, def) !== step) continue;
      setParam(sound, def, own);
      const msg = paramMessageData(sound, def);
      this.client?.setPatchParam(msg).catch(() => {});
    }
    this.stranded.clear();
  }

  /**
   * Takes the synth's sound. One that differs from the screen's keeps the patch number only with
   * `samePatch`; without it the synth may hold any sound, and the number goes blank.
   */
  async loadEditBuffer(samePatch = true): Promise<void> {
    const client = this.client;
    if (!client || this.jobRunning) return;
    const request = async () => {
      if (this.stepValues.size) await this.dropStepValues(client);
      return client.getEditBuffer();
    };
    await this.read(client, request, (p) => {
      if (!this.demo) this.takeBackStranded(p);
      // The sound already being edited keeps its EDITED light and its history.
      if (!sameBytes(p, this.editBuffer)) this.replaceSound(p, samePatch ? this.currentIndex : null, false, 'synth');
    });
  }

  /** Loads a stored patch into the synth's edit buffer and the editor. */
  async loadPatch(index: number): Promise<void> {
    const client = this.client;
    if (!client || this.jobRunning) return;
    await this.read(client, () => client.getPatch(index), (p) => {
      this.library = this.library.map((x, i) => (i === index ? p.slice() : x));
      this.replaceSound(p, index, false, 'synth');
      // A patch that names no slot leaves the pattern and sequence in memory alone.
      if (SLOT_OFFSETS.some((o) => p[o])) this.slotsLoaded();
    });
  }

  /** Sends a patch from the library or a file to the edit buffer without storing it. */
  async auditionPatch(patch: Uint8Array, index: number | null = null): Promise<void> {
    if (this.jobRunning) return;
    const client = this.client;
    const chosen = patch.slice();
    this.auditions++;
    await this.afterNames(client, () => {
      this.dropPending();
      const same = index === this.currentIndex && sameBytes(chosen, this.editBuffer);
      if (!same) this.replaceSound(chosen, index, index === null, 'person');
      return client?.sendEditBuffer(this.sounding());
    });
  }

  /** Puts back a sound that was being edited earlier, with its patch number and EDITED state. */
  restoreSound(sound: Uint8Array, index: number | null, dirty: boolean): void {
    this.dropPending();
    this.editBuffer = sound;
    this.currentIndex = index;
    this.dirty = dirty;
    this.touch();
    this.tellShown(false);
    this.queueSound();
  }

  /** Has the synth play the sound on screen again after a job that loaded others into it. */
  async resendSound(): Promise<void> {
    this.dropPending();
    await this.client?.sendEditBuffer(this.sounding());
  }

  /**
   * Stores each patch over its slot, as given at the call, until `canceled`, reading each back.
   * `written` is told of a slot that took, `progress` of every slot tried. The synth then plays the
   * sound on screen. A rewritten current patch is shown, unless unsaved edits are on screen.
   */
  async writePatches(
    writes: { index: number; data: Uint8Array }[],
    canceled: () => boolean,
    written: (index: number) => void,
    progress: (done: number, total: number) => void = () => {},
  ): Promise<void> {
    const client = this.client;
    if (!client || this.jobRunning) return;
    const backup = emptyBackup();
    for (const { index, data } of writes) backup.patch.set(index, data.slice());
    this.error = '';
    await this.exclusive(async () => {
      let current: Uint8Array | null = null;
      const failed: number[] = [];
      const unchecked: number[] = [];
      try {
        const result = await writeBackup(client, backup, ['patch'], {
          canceled: () => canceled() || this.client !== client,
          progress,
          wrote: (_, index, { stored, ok }) => {
            if (!stored) return void unchecked.push(index);
            if (!ok) return void failed.push(index);
            const data = stored.slice();
            this.dropImport(index);
            if (this.client === client) {
              this.library = this.library.map((p, i) => (i === index ? data : p));
              if (index === this.currentIndex) current = data;
            }
            written(index);
          },
        });
        if (this.client !== client) throw new Error('Connection changed: not all patches were written');
        if (result.stopped === 'protected') this.fail(new Error(PROTECT_ON));
        else if (failed.length || unchecked.length) {
          const parts = [failed.length && `Not stored: ${slotList(failed)}.`, unchecked.length && `No answer about: ${slotList(unchecked)}.`];
          this.fail(new Error(parts.filter(Boolean).join(' ')));
        }
      } catch (e) {
        this.fail(e);
      }
      if (this.client !== client) return;
      if (current && !this.dirty && !sameBytes(current, this.editBuffer)) this.replaceSound(current, this.currentIndex, false, 'person');
      await this.resendSound().catch((e) => this.fail(e));
    });
  }

  /**
   * Sends a sequence from a file to the synth without storing it, and checks that it arrived whole.
   * It follows a name read, which puts its own copy of the sequence back, and holds off the next one.
   * False if nothing is known to have arrived: a long job is under way, or the connection changed.
   */
  async loadSequence(sequence: Uint8Array): Promise<boolean> {
    const client = this.client;
    if (!client) throw new Error('Connect the Kiwi-106 to load a sequence');
    if (this.jobRunning) return false;
    const release = this.hold();
    try {
      const held = await this.afterNames(client, async () => {
        await client.sendSequenceEditBuffer(sequence);
        return client.getSequenceEditBuffer();
      });
      if (!held || this.client !== client) return false;
      this.slotsLoaded({ sequence: held });
      if (!sameBytes(held, sequence)) throw new Error('The sequence did not arrive whole. Import it again.');
      return true;
    } catch (e) {
      // A failure on a connection since closed or replaced is no news.
      if (this.client === client) throw e;
      return false;
    } finally {
      release();
    }
  }

  /**
   * Stores the sound on screen now, even if it has to wait, and reads the slot back. False if it is
   * not known to be stored: there is no synth, a sound is on its way, the connection changed, or the
   * slot does not hold what was sent, which is then said on screen.
   */
  async storeEditBuffer(index: number): Promise<boolean> {
    const client = this.client;
    if (!client || this.loading) return false;
    const buffer = this.editBuffer;
    const sent = buffer.slice();
    this.error = '';
    // A setting sent between the write and the read back would be undone by the read, which loads the slot.
    const release = this.hold();
    let written: Written | null | undefined;
    const attempt = this.attempt;
    this.storing++;
    try {
      // Storing also loads the patch into the synth's edit buffer, so later edits follow it.
      written = await this.afterNames(client, () => verifiedWrite(client, 'patch', index, sent));
      if (!written || this.client !== client) return false;
      if (!written.ok) {
        // The read back left the slot's sound playing.
        await this.resendSound();
        this.failFrom(client, new Error(await whyNotStored(client, written)));
        return false;
      }
    } catch (e) {
      // A failure on a connection since closed or replaced is no news.
      if (this.client !== client) return false;
      throw e;
    } finally {
      if (attempt === this.attempt) this.storing--;
      release();
    }
    const stored = written.stored!;
    this.library = this.library.map((x, i) => (i === index ? stored.slice() : x));
    this.dropImport(index);
    // Another sound may have arrived during the write.
    if (this.editBuffer !== buffer) return true;
    this.currentIndex = index;
    this.dirty = !sameBytes(buffer, sent);
    if (written.adjusted.length) {
      if (!this.dirty) this.replaceSound(stored.slice(), index, false, 'synth');
      this.failFrom(client, new Error(`Stored. The Kiwi-106 changed: ${written.adjusted.join(', ')}.`));
    }
    this.resendStepValues();
    for (const l of this.storedListeners) l(sent);
    this.touch();
    return true;
  }

  private replaceSound(sound: Uint8Array, index: number | null, dirty: boolean, from: SoundSource): void {
    const left = { buffer: this.editBuffer, index: this.currentIndex, dirty: this.dirty };
    this.editBuffer = sound;
    this.currentIndex = index;
    this.dirty = dirty;
    for (const l of this.soundListeners) l(left);
    this.touch();
    if (from !== 'host') this.tellShown(from === 'synth');
  }

  /**
   * Keeps settings in the editor until the returned function is called. The holds of one
   * connection do not count for the next.
   */
  private hold(): () => void {
    const attempt = this.attempt;
    this.loading++;
    return () => {
      if (attempt !== this.attempt) return;
      this.loading--;
      void this.flush();
    };
  }

  /**
   * Asks the synth for a sound and hands it to `arrived`. Settings changed meanwhile belong to the
   * outgoing one: they are dropped once the new one arrives, and sent if it never does.
   */
  private async read(client: KiwiClient, request: () => Promise<Uint8Array>, arrived: (sound: Uint8Array) => void): Promise<void> {
    const release = this.hold();
    const auditions = this.auditions;
    try {
      const sound = await this.afterNames(client, request);
      if (!sound || this.client !== client || auditions !== this.auditions) return;
      this.dropPending();
      arrived(sound);
      this.resendStepValues();
    } catch (e) {
      // A failure on a connection since closed or replaced is no news.
      if (this.client === client) throw e;
    } finally {
      release();
    }
  }

  private dropPending(): void {
    this.pendingParams.clear();
    this.pendingBuffer = false;
  }

  /** Changes one patch parameter locally and on the synth. Rapid changes coalesce. */
  setPatchParam(def: ParamDef, value: number): void {
    if (setParam(this.editBuffer, def, value).length === 0) return;
    this.dirty = true;
    this.touch();
    // With no synth there is nothing to send: connecting reads its sound afresh.
    if (!this.client) return;
    if (this.onRealSynth) for (const l of this.moveListeners) l(def.id, value);
    if (NEEDS_WHOLE_PATCH.has(def.id)) return this.queueSound();
    this.queueParam(def);
  }

  /** Shows settings that something else has already changed on the synth: the host's automation, in the plugin. */
  followSettings(values: Record<string, number>): void {
    for (const [id, value] of Object.entries(values)) {
      const def = PATCH_PARAM_BY_ID.get(id);
      if (def && setParam(this.editBuffer, def, value).length) this.dirty = true;
    }
    this.touch();
  }

  private queueParam(def: ParamDef): void {
    const msg = paramMessageData(this.sounding(), def);
    this.pendingParams.set(msg[0], msg);
    void this.flush();
  }

  /** The sound with the step values in it, which is what the synth is to have. */
  private sounding(): Uint8Array {
    if (!this.stepValues.size) return this.editBuffer;
    const sound = this.editBuffer.slice();
    for (const [id, value] of this.stepValues) setParam(sound, PATCH_PARAM_BY_ID.get(id)!, value);
    return sound;
  }

  /** Gives the synth other values for some settings until the next call. The sound on screen keeps its own. */
  setStepValues(values: ReadonlyMap<string, number>): void {
    const before = this.stepValues;
    const changed = [...new Set([...before.keys(), ...values.keys()])].filter((id) => before.get(id) !== values.get(id));
    if (!changed.length) return;
    this.stepValues = values;
    if (this.client) for (const id of changed) this.queueParam(PATCH_PARAM_BY_ID.get(id)!);
  }

  /** The synth has loaded a sound of its own over the step values. */
  private resendStepValues(): void {
    for (const id of this.stepValues.keys()) this.queueParam(PATCH_PARAM_BY_ID.get(id)!);
  }

  /** Sends the sound's own values in place of the step values, before the synth's buffer is read. */
  private async dropStepValues(client: KiwiClient): Promise<void> {
    const ids = [...this.stepValues.keys()];
    this.stepValues = new Map();
    await Promise.all(ids.map((id) => client.setPatchParam(paramMessageData(this.editBuffer, PATCH_PARAM_BY_ID.get(id)!))));
  }

  /** The synth glides whenever the rate is above zero, whatever its on/off setting says. */
  get portamentoOn(): boolean {
    void this.rev;
    return getParam(this.editBuffer, PORTAMENTO_RATE) > 0;
  }

  setPortamento(on: boolean): void {
    if (on === this.portamentoOn) return;
    if (!on) this.lastPortamentoRate = getParam(this.editBuffer, PORTAMENTO_RATE);
    this.setPatchParam(PORTAMENTO_RATE, on ? this.lastPortamentoRate : 0);
    this.setPatchParam(PORTAMENTO, on ? 1 : 0);
  }

  setPatchName(name: string): void {
    for (let i = 0; i < 20; i++) this.editBuffer[i] = i < name.length ? name.charCodeAt(i) & 0x7f : 0x20;
    this.dirty = true;
    this.touch();
    this.tellShown(false);
    this.queueSound();
  }

  /** Queues the whole sound on screen, in place of any single settings waiting. */
  private queueSound(): void {
    if (!this.client) return;
    this.pendingBuffer = true;
    void this.flush();
  }

  // ---- Pattern and sequence names ----------------------------------------------------------

  /** What tells the connected synth from another; it has no serial number. */
  private synthKey(): string {
    const d = this.device;
    return JSON.stringify([this.demo, this.transportName, d?.deviceId, d?.programVersion, d?.bootloaderVersion, d?.build]);
  }

  get canReadNames(): boolean {
    return !!this.client && !this.loading && !this.savedBuffers && this.namesProgress === null;
  }

  get canRestore(): boolean {
    return !!this.client && !this.loading && this.savedBuffers?.synth === this.synthKey();
  }

  private runNamesJob(work: () => Promise<void>): Promise<void> {
    const client = this.client!;
    const job: Promise<void> = work()
      .catch((e) => this.failFrom(client, e))
      .finally(() => {
        // A job left over from an earlier connection has nothing to reset.
        if (this.namesJob !== job) return;
        this.namesJob = null;
        this.namesProgress = null;
      });
    this.namesJob = job;
    return job;
  }

  /** Reads all stored names, then puts the two edit buffers back as they were. */
  async readSlotNames(): Promise<void> {
    const client = this.client;
    if (!client || this.namesJob || !this.canReadNames) return;
    const synth = this.synthKey();
    this.namesProgress = 0;
    this.namesCanceled = false;
    await this.runNamesJob(() =>
      readStoredNames(client, {
        canceled: () => this.namesCanceled || this.client !== client,
        connected: () => this.client === client,
        saved: (buffers) => (this.savedBuffers = { ...buffers, synth }),
        restored: () => (this.savedBuffers = null),
        name: (kind, slot, name) => {
          if (this.client !== client) return;
          this.slotStored(kind, slot - 1, name);
          if (kind === 'sequence') this.namesProgress = slot;
        },
      }),
    );
    // Not put back: the synth holds a stored slot.
    if (this.savedBuffers && this.client === client) this.slotsLoaded();
  }

  cancelSlotNames(): void {
    this.namesCanceled = true;
  }

  /** Cancels a name read and waits until the edit buffers are back. */
  private async finishNames(): Promise<void> {
    this.namesCanceled = true;
    await this.namesJob;
  }

  /**
   * Runs `start`: at once, or when a name read has put the edit buffers back, with settings held
   * until it has started. Undefined, and an error on screen, if `client` is no longer the connection.
   */
  private async afterNames<T>(client: KiwiClient | null, start: () => T): Promise<Awaited<T> | undefined> {
    if (!this.namesJob) return await start();
    const release = this.hold();
    let started: T;
    try {
      await this.finishNames();
      if (this.client !== client) {
        this.fail(new Error('Connection changed: nothing was done'));
        return undefined;
      }
      started = start();
    } finally {
      // Whatever `start` asked for is in the client's queue by now, ahead of the held settings.
      release();
    }
    return await started;
  }

  private async putBackNames(): Promise<void> {
    this.waiting = true;
    try {
      await this.finishNames();
      // What was waiting with us has asked for its transfers by the next task.
      await new Promise((r) => setTimeout(r));
      await this.client?.idle();
      // A sound that has just arrived reaches the screen before the connection goes.
      await new Promise((r) => setTimeout(r));
    } finally {
      this.waiting = false;
    }
  }

  /** Before the window closes: lets a name read, and what waits for it, finish. False if a copy of the edit buffers is still kept. */
  async prepareClose(): Promise<boolean> {
    if (this.namesJob) await this.putBackNames();
    if (!this.savedBuffers) return true;
    this.fail(new Error('Unsaved pattern and sequence would be lost. Close again to quit anyway.'));
    return false;
  }

  /** A long job or a WRITE is under way, so the connection has to stay as it is. */
  get synthBusy(): boolean {
    return this.jobs > 0 || this.storing > 0;
  }

  get jobRunning(): boolean {
    return this.jobs > 0;
  }

  /**
   * Runs a long job that loads patches, with no name read alongside it, settings held and loads
   * ignored until it ends.
   */
  async exclusive(work: () => Promise<void>): Promise<void> {
    const release = this.hold();
    const attempt = this.attempt;
    this.jobs++;
    const { client } = this;
    try {
      await this.afterNames(client, async () => {
        if (client && this.stepValues.size) await this.dropStepValues(client);
        await work();
      });
    } finally {
      if (attempt === this.attempt) this.jobs--;
      release();
      this.slotsLoaded();
    }
  }

  /**
   * Runs a long job that loads stored patterns and sequences, then has the synth play the sound on screen
   * again and puts both edit buffers back. `work` returns what it stored in the current patch's slot.
   * Nothing runs unless a name read could.
   */
  async slotJob(work: (client: KiwiClient) => Promise<Uint8Array | null>): Promise<void> {
    const client = this.client;
    if (!client || !this.canReadNames) return;
    const synth = this.synthKey();
    await this.exclusive(async () => {
      const before = await saveEditBuffers(client);
      this.savedBuffers = { ...before, synth };
      try {
        const current = await work(client);
        if (current && this.client === client && !this.dirty && !sameBytes(current, this.editBuffer)) this.replaceSound(current, this.currentIndex, false, 'person');
      } finally {
        if (this.client !== client) throw new Error(NOT_PUT_BACK);
        await this.resendSound().catch((e) => this.fail(e));
        await restoreEditBuffers(client, before);
        this.savedBuffers = null;
      }
    });
  }

  /** Sends the saved edit buffers to the synth they came from. */
  async restoreSaved(): Promise<void> {
    const client = this.client;
    const saved = this.savedBuffers;
    if (!client || !saved || this.namesJob || !this.canRestore) return;
    this.error = '';
    await this.runNamesJob(async () => {
      await restoreEditBuffers(client, saved);
      this.savedBuffers = null;
      this.slotsLoaded(saved);
    });
  }

  discardSaved(): void {
    this.savedBuffers = null;
  }

  /** MIDI channel the synth listens on (0-15); channel 1 until the globals are read. */
  private noteChannel(): number {
    return this.globalsLoaded ? this.globals[0] & 0x0f : 0;
  }

  noteOn(note: number, velocity = 100): void {
    if (!this.client) return;
    const channel = this.noteChannel();
    this.heldNotes.set(note, channel);
    this.play(this.client, Uint8Array.of(0x90 | channel, note & 0x7f, velocity));
    for (const l of this.playedListeners) l(note, true);
  }

  noteOff(note: number): void {
    const channel = this.heldNotes.get(note) ?? this.noteChannel();
    this.heldNotes.delete(note);
    if (this.client) this.play(this.client, Uint8Array.of(0x80 | channel, note & 0x7f, 0));
    for (const l of this.playedListeners) l(note, false);
  }

  /** A note the plugin has played for the host's track; null when the host ends them all. */
  trackPlayed(note: number | null, on: boolean): void {
    const notes = note === null ? [...this.trackNotes] : [note];
    for (const n of notes) {
      if (on) this.trackNotes.add(n);
      else this.trackNotes.delete(n);
      for (const l of this.playedListeners) l(n, on);
    }
  }

  /** Lets go of every held key while the synth it sounds on can still be told. */
  private releaseNotes(): void {
    for (const note of [...this.heldNotes.keys()]) this.noteOff(note);
  }

  /** Pitch bend on the synth's channel, -1 to 1. */
  pitchBend(amount: number): void {
    const v = Math.max(0, Math.min(16383, Math.round(8192 + amount * 8192)));
    if (this.client) this.play(this.client, Uint8Array.of(0xe0 | this.noteChannel(), v & 0x7f, v >> 7));
  }

  setGlobalParam(def: ParamDef, value: number): void {
    if (setParam(this.globals, def, value).length === 0) return;
    this.touch();
    const client = this.client;
    client?.setGlobalParam(paramMessageData(this.globals, def)).catch((e) => this.failFrom(client, e));
    // The synth ignores messages carrying its old ID, so ask it for the one it has now.
    if (def.id === 'deviceId') client?.inquire().catch((e) => this.failFrom(client, e));
  }

  // One message per parameter per round: a slider drag sends its latest value, not every step.
  private async flush(): Promise<void> {
    const client = this.client;
    if (!client || this.flushing === client) return;
    this.flushing = client;
    try {
      // A lost or replaced connection ends the round, and a hold pauses it.
      while (this.client === client && !this.loading && (this.pendingParams.size || this.pendingBuffer)) {
        // A slot change or a whole patch must not be undone by the restore after a name read.
        if (this.namesJob && (this.pendingBuffer || SLOT_OFFSETS.some((o) => this.pendingParams.has(o)))) {
          await this.finishNames();
          continue;
        }
        if (this.pendingBuffer) {
          this.dropPending();
          await client.sendEditBuffer(this.sounding());
          continue;
        }
        const [key, msg] = this.pendingParams.entries().next().value!;
        this.pendingParams.delete(key);
        await client.setPatchParam(msg);
        if (SLOT_OFFSETS.includes(key)) this.slotsLoaded();
      }
    } catch (e) {
      this.failFrom(client, e);
    } finally {
      if (this.flushing === client) this.flushing = null;
    }
  }
}

export const app = new AppState();
