// Request/reply conversations with a Kiwi-106. One request is in flight at a time: the synth
// answers in order and some replies (patch dump) carry no tag tying them to their request.

import { GLOBAL_SIZE } from '../protocol/global';
import { getParam, PATCH_PARAM_BY_ID, PATCH_SIZE, paramMessageData, patchAddress } from '../protocol/patch';
import { PATTERN_SIZE } from '../protocol/sequence';
import { buildMessage, Cmd, deviceInquiry, type InquiryReply, type KiwiMessage, parseInquiryReply, parseMessage, splitSysex } from '../protocol/sysex';
import type { Transport } from './transport';

export class TimeoutError extends Error {}

/** How often a dump is asked for while it keeps arriving damaged. */
export const TRIES = 3;

/** A dump with exactly `size` data bytes, all seven bits. */
export const isWhole = (data: Uint8Array, size: number): boolean => data.length === size && data.every((b) => b < 0x80);

export interface ClientOptions {
  deviceId?: number;
  timeoutMs?: number;
  /** Pause after each memory write; the manual asks for 500 ms between stored dumps. */
  writeGapMs?: number;
  /** How long a send may take to leave the computer before it counts as failed. */
  drainTimeoutMs?: number;
}

export type TrafficListener = (dir: 'in' | 'out', bytes: Uint8Array, at: number) => void;

export class KiwiClient {
  deviceId: number;
  private readonly timeoutMs: number;
  private readonly writeGapMs: number;
  private readonly drainTimeoutMs: number;
  private queue: Promise<unknown> = Promise.resolve();
  private waiters: { match: (b: Uint8Array) => boolean; resolve: (b: Uint8Array) => void }[] = [];
  private unsubscribe: () => void;
  private traffic = new Set<TrafficListener>();
  /** Unsolicited Kiwi messages, e.g. the synth echoing a front-panel edit. */
  private unsolicited = new Set<(m: KiwiMessage) => void>();

  constructor(
    readonly transport: Transport,
    opts: ClientOptions = {},
  ) {
    this.deviceId = opts.deviceId ?? 0;
    this.timeoutMs = opts.timeoutMs ?? 2000;
    this.writeGapMs = opts.writeGapMs ?? 500;
    this.drainTimeoutMs = opts.drainTimeoutMs ?? 10000;
    this.unsubscribe = transport.onMessage((bytes, at) => this.receive(bytes, at));
  }

  close(): void {
    this.unsubscribe();
    this.transport.close();
  }

  onTraffic(l: TrafficListener): () => void {
    this.traffic.add(l);
    return () => this.traffic.delete(l);
  }

  onUnsolicited(l: (m: KiwiMessage) => void): () => void {
    this.unsolicited.add(l);
    return () => this.unsolicited.delete(l);
  }

  private receive(bytes: Uint8Array, at: number): void {
    // Clock ticks, which the synth repeats on its MIDI Out, would bury everything else.
    if (bytes[0] === 0xf8) return;
    for (const msg of bytes[0] === 0xf0 ? splitSysex(bytes) : [bytes]) {
      for (const l of this.traffic) l('in', msg, at);
      const i = this.waiters.findIndex((w) => w.match(msg));
      if (i >= 0) {
        const [w] = this.waiters.splice(i, 1);
        w.resolve(msg);
        continue;
      }
      const parsed = parseMessage(msg);
      if (parsed) for (const l of this.unsolicited) l(parsed);
    }
  }

  private send(bytes: Uint8Array): void {
    for (const l of this.traffic) l('out', bytes, performance.now());
    this.transport.send(bytes);
  }

  /** Runs `fn` after every earlier conversation has finished. */
  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private expect(match: (b: Uint8Array) => boolean, timeoutMs = this.timeoutMs): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const waiter = {
        match,
        resolve: (b: Uint8Array) => {
          clearTimeout(timer);
          resolve(b);
        },
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new TimeoutError('The Kiwi-106 did not answer'));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  private request(cmd: number, data: number[], replyCmd: number, timeoutMs?: number, address: number[] = []): Promise<KiwiMessage> {
    return this.serialize(async () => {
      const reply = this.expect((b) => {
        const m = parseMessage(b);
        return m !== null && m.cmd === replyCmd && address.every((v, i) => m.data[i] === v);
      }, timeoutMs);
      this.send(buildMessage(this.deviceId, cmd, data));
      return parseMessage(await reply)!;
    });
  }

  private write(cmd: number, data: ArrayLike<number>, gapMs = 0): Promise<void> {
    return this.serialize(async () => {
      this.send(buildMessage(this.deviceId, cmd, data));
      await this.drain();
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    });
  }

  private drain(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new TimeoutError('Sending to the Kiwi-106 did not finish')), this.drainTimeoutMs);
      this.transport.drain().then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  /** Resolves once every conversation asked for so far has finished. */
  idle(): Promise<void> {
    return this.serialize(async () => {});
  }

  // ---- Discovery --------------------------------------------------------------------------

  inquire(timeoutMs = 1000): Promise<InquiryReply> {
    return this.serialize(async () => {
      const reply = this.expect((b) => parseInquiryReply(b) !== null, timeoutMs);
      this.send(deviceInquiry());
      const r = parseInquiryReply(await reply)!;
      this.deviceId = r.deviceId;
      return r;
    });
  }

  // ---- Reads ------------------------------------------------------------------------------

  async getGlobals(): Promise<Uint8Array> {
    return fit((await this.request(Cmd.RequestGlobalDump, [], Cmd.GlobalDump)).data, GLOBAL_SIZE);
  }

  /** The two null bytes ahead of the edit buffer are dropped. */
  async getEditBuffer(): Promise<Uint8Array> {
    return this.wholePatch(async () => (await this.request(Cmd.RequestPatchEditBuffer, [], Cmd.PatchEditBuffer)).data.subarray(2));
  }

  /** Reading a stored patch also loads it into the edit buffer (manual warning on $05). */
  async getPatch(index: number): Promise<Uint8Array> {
    return this.wholePatch(() => this.requestDump(Cmd.RequestPatch, patchAddress(index), Cmd.Patch));
  }

  private async wholePatch(request: () => Promise<Uint8Array>): Promise<Uint8Array> {
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const data = await request();
      if (isWhole(data, PATCH_SIZE)) return data.slice();
    }
    throw new Error('The sound arrived damaged. Try again.');
  }

  /** As sent, so that a short dump can be told from a whole one. */
  async getPatternEditBuffer(): Promise<Uint8Array> {
    return (await this.request(Cmd.RequestPatternEditBuffer, [], Cmd.PatternEditBuffer)).data.slice(1);
  }

  async getPattern(slot: number): Promise<Uint8Array> {
    return fit(await this.requestDump(Cmd.RequestPattern, [slot], Cmd.Pattern), PATTERN_SIZE);
  }

  /** Payload length is whatever the synth sends; the manual is inconsistent about it. */
  async getSequence(slot: number): Promise<Uint8Array> {
    return this.requestDump(Cmd.RequestSequence, [slot], Cmd.Sequence, 5000);
  }

  async getSequenceEditBuffer(): Promise<Uint8Array> {
    return (await this.request(Cmd.RequestSequenceEditBuffer, [], Cmd.SequenceEditBuffer, 5000)).data.slice(1);
  }

  /**
   * The data of the dump answering a request for `address`, as sent, so that a damaged one can be told
   * from a whole one. A late reply for another slot is not taken for this one.
   */
  async requestDump(cmd: number, address: number[], replyCmd: number, timeoutMs?: number): Promise<Uint8Array> {
    return (await this.request(cmd, address, replyCmd, timeoutMs, address)).data.slice(address.length);
  }

  // ---- Writes -----------------------------------------------------------------------------

  /** Live edit of one edit-buffer byte or 12-bit pair; see paramMessageData. */
  setPatchParam(bytes: [number, number, number]): Promise<void> {
    return this.write(Cmd.PatchParam, bytes);
  }

  /** Past the queue, for a last word before the connection closes. */
  setPatchParamNow(bytes: [number, number, number]): void {
    this.send(buildMessage(this.deviceId, Cmd.PatchParam, bytes));
  }

  /** Globals go one setting at a time: the synth scrambles its tempo and levels when sent the whole block. */
  setGlobalParam(bytes: [number, number, number]): Promise<void> {
    return this.write(Cmd.GlobalParam, bytes);
  }

  /** The synth turns portamento off when a whole patch arrives, so the switch is sent again after it. */
  async sendEditBuffer(patch: Uint8Array): Promise<void> {
    const portamento = PATCH_PARAM_BY_ID.get('portamento')!;
    const sent = this.write(Cmd.PatchEditBuffer, [0, 0, ...patch]);
    if (getParam(patch, portamento)) void this.setPatchParam(paramMessageData(patch, portamento));
    return sent;
  }

  /** Stores into patch memory (rear memory-protect switch must be off) and loads it to the edit buffer. */
  storePatch(index: number, patch: Uint8Array): Promise<void> {
    return this.write(Cmd.Patch, [...patchAddress(index), ...patch], this.writeGapMs);
  }

  storePattern(slot: number, pattern: Uint8Array): Promise<void> {
    return this.write(Cmd.Pattern, [slot, ...pattern], this.writeGapMs);
  }

  sendPatternEditBuffer(pattern: Uint8Array): Promise<void> {
    return this.write(Cmd.PatternEditBuffer, [0, ...pattern]);
  }

  /** Loads a sequence without storing it. The synth needs the write gap before it takes anything else. */
  sendSequenceEditBuffer(seq: Uint8Array): Promise<void> {
    return this.write(Cmd.SequenceEditBuffer, [0, ...seq], this.writeGapMs);
  }

  /** Changes one step of the loaded sequence, also while it plays: the synth sounds it the next time round. */
  setSequenceStep(step: number, bytes: Uint8Array): Promise<void> {
    return this.write(Cmd.SequenceStep, [step, ...bytes]);
  }

  storeSequence(slot: number, seq: Uint8Array): Promise<void> {
    return this.write(Cmd.Sequence, [slot, ...seq], this.writeGapMs);
  }

  /** Sends a raw message (a .syx file entry) and waits for the cable plus the write gap. */
  sendRaw(bytes: Uint8Array, gapMs = this.writeGapMs): Promise<void> {
    return this.serialize(async () => {
      this.send(bytes);
      await this.drain();
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    });
  }
}

/** Copies into a buffer of exactly `size` bytes, zero-padding or truncating. */
function fit(data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  out.set(data.subarray(0, size));
  return out;
}
