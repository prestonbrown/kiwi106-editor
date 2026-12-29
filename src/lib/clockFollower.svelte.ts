// Runs the synth from the clock arriving at another MIDI input, and keeps what is heard of it for the screen.

import type { KiwiClient } from './midi/client';
import type { ClockLink } from './midi/clock-link';
import type { MidiPorts, PortInfo } from './midi/ports';
import { PortGoneError } from './midi/transport';
import { GLOBAL_PARAM_BY_ID } from './protocol/global';
import { getParam, PATCH_PARAM_BY_ID, type ParamDef } from './protocol/patch';
import { evenTicks } from './protocol/timing';

const ARP_ENABLE = PATCH_PARAM_BY_ID.get('arpEnable')!;
const ARP_DIVIDE = PATCH_PARAM_BY_ID.get('arpClockDivide')!;
const CLOCK_KEY = 'kiwi106.clockFrom';
const CLOCK_INTERNAL = 0;
const CLOCK_MIDI = 1;

/** What following a clock needs from the app, asked for when it is used. */
export interface ClockHost {
  client(): KiwiClient | null;
  midi(): MidiPorts | null;
  inputs(): readonly PortInfo[];
  /** The input the synth is connected to, which is never the clock source. */
  inputId(): string;
  /** The sound being edited. */
  sound(): Uint8Array;
  setGlobalParam(def: ParamDef, value: number): void;
  fail(e: unknown): void;
  note(text: string): void;
}

export class ClockFollower {
  /** Name of the MIDI input whose clock drives the synth; empty when it keeps its own time. */
  from = $state(localStorage.getItem(CLOCK_KEY) ?? '');
  running = $state(false);
  bpm = $state<number | null>(null);
  /** On for the first half of each beat. */
  beat = $state(false);
  private link: ClockLink | null = null;
  /** The named clock source is not there; listen when a port by that name appears. */
  private missing = false;

  constructor(private readonly host: ClockHost) {}

  /** Runs the synth from the clock arriving at the named input, or from its own clock when empty. */
  follow(name: string): void {
    this.end();
    this.missing = false;
    this.from = name;
    localStorage.setItem(CLOCK_KEY, name);
    const source = GLOBAL_PARAM_BY_ID.get('clockSource')!;
    if (!name) {
      this.host.setGlobalParam(source, CLOCK_INTERNAL);
      return;
    }
    const client = this.host.client();
    const midi = this.host.midi();
    const input = this.host.inputs().find((p) => p.name === name && p.id !== this.host.inputId());
    if (!client || !midi) return;
    if (!input) {
      this.missing = true;
      return;
    }
    this.host.setGlobalParam(source, CLOCK_MIDI);

    this.link = midi.relayClock(input.id, client.transport, {
      arpStep: () => this.arpStep(),
      onState: ({ bpm, running, beat }) => {
        if (bpm !== undefined) this.bpm = bpm;
        if (running !== undefined) this.running = running;
        if (beat !== undefined) this.beat = beat;
      },
      onError: (e) => {
        if (!(e instanceof PortGoneError)) return this.host.fail(e);
        this.missing = true;
        this.host.note(`Clock source ${name} disconnected`);
      },
    });
  }

  /** The sound has changed, and with it perhaps the arpeggio. */
  refresh(): void {
    this.link?.refresh();
  }

  /** Ticks in each step of the arpeggio the synth is set to play, or 0 if there is none to line up. */
  private arpStep(): number {
    const sound = this.host.sound();
    return getParam(sound, ARP_ENABLE) ? (evenTicks(getParam(sound, ARP_DIVIDE)) ?? 0) : 0;
  }

  private end(): void {
    this.link?.stop();
    this.link = null;
    this.running = this.beat = false;
    this.bpm = null;
  }

  /** The ports have changed: a source that was missing may be back. */
  portsChanged(): void {
    const back = this.host.inputs().some((p) => p.name === this.from && p.id !== this.host.inputId());
    if (this.missing && this.host.client() && back) this.follow(this.from);
  }

  /** Stops listening. The chosen source stays, for the next connection to look for. */
  stop(): void {
    this.end();
    this.missing = false;
  }
}
