// Passes another device's MIDI clock to the synth. A clock tick says how fast, not where the beat is.
// The relay finds the source's beat from a Start or a kick drum. The Kiwi's arpeggiator keeps its own tick
// count, which nothing resets and which slips whenever a sound loads, so the relay listens to the arp notes
// the Kiwi reports on its MIDI Out and holds ticks back until those notes fall on the source's beat.

import { TICKS_PER_BEAT } from '../protocol/timing';

const TICK = 0xf8;
const START = 0xfa;
const CONTINUE = 0xfb;
const STOP = 0xfc;
const KICK = 36;
/** With no Start message or kick drum to go by, begin after this many ticks. */
const GIVE_UP_TICKS = 8 * TICKS_PER_BEAT;
/** A silence this long means the source stopped and has to be lined up again. */
const LOST_MS = 500;
/** A note leaves the Kiwi this long after the tick that caused it. */
const NOTE_DELAY_MS = 5;
/** Notes in a row that must be off by the same amount before ticks are held back. */
const AGREEING_NOTES = 2;

export class ClockRelay {
  running = false;
  /** Ticks passed on since the start; 0 is the first beat. */
  count = 0;
  private times: number[] = [];
  private waited = 0;
  private startOnNextTick = false;
  private hold = 0;
  private lastLate = 0;
  private agreeing = 0;

  constructor(private readonly send: (bytes: Uint8Array) => void) {}

  /** One message from the source, with its arrival time in ms. */
  handle(bytes: ArrayLike<number>, at: number): void {
    const status = bytes[0];
    if (status === TICK) this.tick(at);
    else if (status === START || status === CONTINUE) {
      this.running = false;
      this.startOnNextTick = true;
    } else if (status === STOP) {
      // The source may keep ticking while stopped. Ticks still pass, so an arpeggio can be played on its own.
      this.send(Uint8Array.of(STOP));
    } else if (!this.running && (status & 0xf0) === 0x90 && bytes[1] === KICK && bytes[2] > 0) this.kick(at);
  }

  /** An arpeggio note reported by the synth, playing one step every `stepTicks` ticks. */
  arpNote(at: number, stepTicks: number): void {
    const [before, last] = this.times.slice(-2);
    if (!this.running || last === undefined || this.hold > 0) return;
    const ticksSince = Math.round((at - NOTE_DELAY_MS - last) / (last - before));
    const late = (((this.count + ticksSince) % stepTicks) + stepTicks) % stepTicks;
    this.agreeing = late === this.lastLate ? this.agreeing + 1 : 1;
    this.lastLate = late;
    if (late === 0 || this.agreeing < AGREEING_NOTES) return;
    this.hold = stepTicks - late;
    this.agreeing = 0;
  }

  /** Beats per minute over the last two beats, or null before one has passed. */
  get bpm(): number | null {
    const t = this.times;
    return t.length > TICKS_PER_BEAT ? (60000 * (t.length - 1)) / TICKS_PER_BEAT / (t[t.length - 1] - t[0]) : null;
  }

  /** Whether the latest tick turned the beat light on or off, or null if it did neither. */
  get beatEdge(): boolean | null {
    const step = this.count % TICKS_PER_BEAT;
    return this.running && (step === 0 || step === TICKS_PER_BEAT / 2) ? step === 0 : null;
  }

  private tick(at: number): void {
    const last = this.times[this.times.length - 1];
    if (last !== undefined && at - last > LOST_MS) {
      this.running = false;
      this.waited = 0;
      this.times = [];
    }
    this.times.push(at);
    if (this.times.length > 2 * TICKS_PER_BEAT + 1) this.times.shift();
    if (this.running) {
      this.count++;
      if (this.hold > 0) this.hold--;
      else this.send(Uint8Array.of(TICK));
    } else if (this.startOnNextTick || ++this.waited >= GIVE_UP_TICKS) this.begin();
  }

  /** The kick belongs to whichever tick is nearer: the one just gone, or the one about to come. */
  private kick(at: number): void {
    const [before, last] = this.times.slice(-2);
    if (last === undefined) return;
    if (at - last < (last - before) / 2) this.begin();
    else this.startOnNextTick = true;
  }

  private begin(): void {
    this.running = true;
    this.startOnNextTick = false;
    this.waited = 0;
    this.count = 0;
    this.hold = 0;
    this.agreeing = 0;
    this.send(Uint8Array.of(START));
    this.send(Uint8Array.of(TICK));
  }
}
