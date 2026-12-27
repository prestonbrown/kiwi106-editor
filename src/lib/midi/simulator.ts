// A Kiwi-106 in software that answers the documented SysEx commands. It backs demo mode and
// the tests. Where the manual is ambiguous it follows the editor's reading, so it confirms
// internal consistency only; the hardware is the authority.

import { GLOBAL_PARAMS, GLOBAL_SIZE } from '../protocol/global';
import { getParam, newPatch, PATCH_COUNT, PATCH_PARAM_BY_ID, PATCH_PARAMS, PATCH_SIZE, PATCHES_PER_BANK } from '../protocol/patch';
import { emptyStep, encodePattern, encodeSequence, PATTERN_SIZE, SEQUENCE_SIZE, type SeqStep, SLOT_COUNT } from '../protocol/sequence';
import { buildMessage, Cmd, parseMessage, splitSysex } from '../protocol/sysex';
import type { MessageListener, Transport } from './transport';

const DEMO_PATTERNS = ['Four Square', 'Skipping Stone', 'Long Short Short'];
const DEMO_SEQUENCES = ['Night Ferry', 'Rubber Stairs', 'Glass Tram'];

function demoPattern(name: string, every: number): Uint8Array {
  return encodePattern({ name, sections: Array.from({ length: 16 }, (_, i) => i % every === 0), length: 16 });
}

function demoSequence(name: string, root: number): Uint8Array {
  const steps: SeqStep[] = [0, 3, 7, 10].map((up) => {
    const step = emptyStep();
    step.notes[0] = root + up;
    step.levels[0] = 100;
    return step;
  });
  return encodeSequence({ name, steps, raw: new Uint8Array(SEQUENCE_SIZE) });
}

export class VirtualKiwi {
  deviceId = 0;
  version = { progMajor: 2, progMinor: 7, bootMajor: 2, bootMinor: 3, build: 1 };
  globals = new Uint8Array(GLOBAL_SIZE);
  editBuffer = newPatch();
  patches: Uint8Array[] = Array.from({ length: PATCH_COUNT }, (_, i) => newPatch(`Patch ${i + 1}`));
  patterns: Uint8Array[] = Array.from({ length: SLOT_COUNT }, (_, i) =>
    DEMO_PATTERNS[i] ? demoPattern(DEMO_PATTERNS[i], i + 1) : new Uint8Array(PATTERN_SIZE),
  );
  patternEdit = new Uint8Array(PATTERN_SIZE);
  sequences: Uint8Array[] = Array.from({ length: SLOT_COUNT }, (_, i) =>
    DEMO_SEQUENCES[i] ? demoSequence(DEMO_SEQUENCES[i], 48 + 5 * i) : new Uint8Array(SEQUENCE_SIZE),
  );
  sequenceEdit = new Uint8Array(SEQUENCE_SIZE);
  /** Every message received, for tests. */
  received: Uint8Array[] = [];

  /** Hardware faults to imitate: voices with no output, and each filter's tuning error. */
  faults = { dead: [] as number[], filterCents: [0, 0, 0, 0, 0, 0] };
  private voices: { note: number; on: boolean }[] = Array.from({ length: 6 }, () => ({ note: 0, on: false }));
  /** The synth never starts this count over, so a test must not assume where it stands. */
  nextVoice = 3;

  /** The rear switch: stored slots take no writes, without a word, and the globals report it. */
  get memoryProtected(): boolean {
    return this.globals[0x17] === 0;
  }
  set memoryProtected(on: boolean) {
    this.globals[0x17] = on ? 0 : 1;
  }

  constructor() {
    this.globals[0x05] = 1; // SysEx on
    this.memoryProtected = false;
  }

  private param(id: string): number {
    return getParam(this.editBuffer, PATCH_PARAM_BY_ID.get(id)!);
  }

  /** Note on and off. Every note moves the voice count on by one, in every mode; mono sounds voice 1 only. */
  playNote(note: number, on: boolean): void {
    if (!on) {
      for (const v of this.voices) if (v.note === note) v.on = false;
      return;
    }
    const mode = this.param('voiceMode');
    if (mode >= 4) this.voices[0] = { note, on };
    else if (mode >= 2) this.voices = this.voices.map(() => ({ note, on }));
    else this.voices[this.nextVoice] = { note, on };
    this.nextVoice = (this.nextVoice + 1) % this.voices.length;
  }

  /** The output over the `n` samples ending at `now` seconds. Only the waveform and filter self-oscillation. */
  render(n: number, sampleRate: number, now: number): Float32Array {
    const out = new Float32Array(n);
    const saw = this.param('dcoSaw') === 1;
    const whistle = this.param('vcfResonance') > 4000;
    this.voices.forEach((v, k) => {
      if (!v.on || this.faults.dead.includes(k)) return;
      const hz = 440 * 2 ** ((v.note - 69) / 12);
      const filterHz = 4 * hz * 2 ** (this.faults.filterCents[k] / 1200);
      for (let i = 0; i < n; i++) {
        const t = now + (i - n) / sampleRate;
        if (saw) out[i] += 0.1 * (2 * ((t * hz) % 1) - 1);
        if (whistle) out[i] += 0.08 * Math.sin(2 * Math.PI * filterHz * t);
      }
    });
    for (let i = 0; i < n; i++) out[i] += 0.0008 * (Math.random() * 2 - 1);
    return out;
  }

  /** Returns the replies to one incoming message. */
  handle(bytes: Uint8Array): Uint8Array[] {
    this.received.push(bytes);
    if (bytes[1] === 0x7e && bytes[3] === 0x06 && bytes[4] === 0x01) {
      const v = this.version;
      return [Uint8Array.of(0xf0, 0x7e, 0x7f, 0x06, 0x02, 0x00, 0x21, 0x16, 0x60, 0x03, 0x00, v.progMajor, v.progMinor, v.bootMajor, v.bootMinor, v.build, this.deviceId, 0xf7)];
    }
    const m = parseMessage(bytes);
    if (!m || m.deviceId !== this.deviceId || !this.globals[0x05]) return [];
    const d = m.data;
    const reply = (cmd: number, data: ArrayLike<number>) => [buildMessage(this.deviceId, cmd, data)];
    const writable = !this.memoryProtected;
    switch (m.cmd) {
      case Cmd.RequestGlobalDump:
        return reply(Cmd.GlobalDump, this.globals);
      case Cmd.GlobalDump: {
        const protect = this.memoryProtected;
        this.globals.set(d.subarray(0, GLOBAL_SIZE));
        this.memoryProtected = protect;
        return [];
      }
      case Cmd.RequestPatchEditBuffer:
        return reply(Cmd.PatchEditBuffer, [0, 0, ...this.editBuffer]);
      case Cmd.PatchEditBuffer:
        this.editBuffer = d.slice(2, 2 + PATCH_SIZE);
        return [];
      case Cmd.RequestPatch: {
        const i = d[0] * PATCHES_PER_BANK + d[1];
        this.editBuffer = this.patches[i].slice();
        return reply(Cmd.Patch, [d[0], d[1], ...this.patches[i]]);
      }
      case Cmd.Patch: {
        const i = d[0] * PATCHES_PER_BANK + d[1];
        const p = d.slice(2, 2 + PATCH_SIZE);
        if (writable) this.patches[i] = p;
        this.editBuffer = p.slice();
        return [];
      }
      case Cmd.RequestPatchName:
        return reply(Cmd.PatchName, this.editBuffer.subarray(0, 20));
      case Cmd.PatchName:
        this.editBuffer.set(d.subarray(0, 20), 0);
        return [];
      case Cmd.RequestPatchParam:
        return reply(Cmd.PatchParam, [d[0], this.editBuffer[d[0]], this.editBuffer[d[0] + 1] ?? 0]);
      case Cmd.PatchParam:
        this.setPair(this.editBuffer, d);
        return [];
      case Cmd.RequestGlobalParam:
        return reply(Cmd.GlobalParam, [d[0], this.globals[d[0]], this.globals[d[0] + 1] ?? 0]);
      case Cmd.GlobalParam:
        this.setPair(this.globals, d);
        return [];
      case Cmd.RequestPattern:
        this.patternEdit = this.patterns[d[0]].slice();
        return reply(Cmd.Pattern, [d[0], ...this.patterns[d[0]]]);
      case Cmd.Pattern:
        if (writable) this.patterns[d[0]] = d.slice(1, 1 + PATTERN_SIZE);
        this.patternEdit = d.slice(1, 1 + PATTERN_SIZE);
        return [];
      case Cmd.RequestPatternEditBuffer:
        return reply(Cmd.PatternEditBuffer, [0, ...this.patternEdit]);
      case Cmd.PatternEditBuffer:
        this.patternEdit = d.slice(1, 1 + PATTERN_SIZE);
        return [];
      case Cmd.RequestSequence:
        this.sequenceEdit = this.sequences[d[0]].slice();
        return reply(Cmd.Sequence, [d[0], ...this.sequences[d[0]]]);
      case Cmd.Sequence:
        if (writable) this.sequences[d[0]] = d.slice(1, 1 + SEQUENCE_SIZE);
        this.sequenceEdit = d.slice(1, 1 + SEQUENCE_SIZE);
        return [];
      case Cmd.RequestSequenceEditBuffer:
        return reply(Cmd.SequenceEditBuffer, [0, ...this.sequenceEdit]);
      case Cmd.SequenceEditBuffer:
        this.sequenceEdit = d.slice(1, 1 + SEQUENCE_SIZE);
        return [];
    }
    return [];
  }

  // $0e/$10: offset, hi, lo. A 12-bit value's hi byte is non-zero or its pair follows.
  // Single-byte parameters send hi = 0 and the byte in lo. Without knowing the parameter the
  // simulator cannot tell a 12-bit pair whose hi is 0 from a single byte, so it writes lo to
  // offset+1 when the offset is a known 12-bit hi byte.
  private setPair(target: Uint8Array, d: Uint8Array): void {
    const [off, hi, lo] = d;
    if (twelveBitOffsets(target.length).has(off)) {
      target[off] = hi;
      target[off + 1] = lo;
    } else target[off] = lo;
  }
}

const PATCH_U12 = new Set(PATCH_PARAMS.filter((p) => p.kind === 'u12').map((p) => p.offset));
const GLOBAL_U12 = new Set(GLOBAL_PARAMS.filter((p) => p.kind === 'u12').map((p) => p.offset));
function twelveBitOffsets(size: number): Set<number> {
  return size === PATCH_SIZE ? PATCH_U12 : GLOBAL_U12;
}

/** A Transport wired to a VirtualKiwi, with a simulated cable delay. */
export class SimTransport implements Transport {
  readonly name = 'Virtual Kiwi-106';
  private listeners = new Set<MessageListener>();

  constructor(
    readonly kiwi = new VirtualKiwi(),
    private readonly latencyMs = 2,
  ) {}

  send(bytes: Uint8Array): void {
    const kind = bytes[0] & 0xf0;
    if (kind === 0x90 || kind === 0x80) this.kiwi.playNote(bytes[1], kind === 0x90 && bytes[2] > 0);
    for (const msg of splitSysex(bytes)) {
      const replies = this.kiwi.handle(msg);
      for (const r of replies) setTimeout(() => this.listeners.forEach((l) => l(r, performance.now())), this.latencyMs);
    }
  }

  async drain(): Promise<void> {}

  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.listeners.clear();
  }
}
