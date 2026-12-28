// Playing on the synth: which step it is on, and the settings each step needs, sent just before it.

import { cableMs } from '../midi/transport';
import { getParam, PATCH_PARAM_BY_ID } from '../protocol/patch';
import type { SeqStep } from '../protocol/sequence';
import { stepMs } from '../protocol/timing';
import { app } from '../state.svelte';
import { Playhead } from './playhead';
import { type StepSettings, usedSettings, valuesFor } from './stepSettings';

const TICK_MS = 8;
/** A step's settings go out this long before it, or this share of a short step. */
const LEAD_MS = 60;
const LEAD_SHARE = 0.35;
/** Time the message for one setting, 12 bytes, takes on the cable. */
const MESSAGE_MS = cableMs(12, true);

const patchValue = (id: string) => getParam(app.editBuffer, PATCH_PARAM_BY_ID.get(id)!);

export class StepPlayer {
  /** The step the synth is playing. */
  playStep = $state<number | null>(null);

  private readonly head: Playhead;
  private timer: ReturnType<typeof setInterval> | undefined;
  private preparedAt = -Infinity;
  /** Step settings have gone to the synth since they were last put back. */
  private used = false;

  constructor(
    /** The steps in the synth's memory; null while they are not known. */
    private readonly held: () => readonly SeqStep[] | null,
    private readonly settings: () => StepSettings,
  ) {
    this.head = new Playhead(
      () => held() ?? [],
      (step) => this.stepMs(step),
    );
  }

  get playing(): boolean {
    void app.rev;
    return patchValue('seqEnable') === 1;
  }

  stepMs(step: number): number {
    return stepMs(patchValue('seqClockDivide'), app.bpm, step);
  }

  play(on: boolean): void {
    if (on) {
      this.head.start();
      this.prepare(0);
    } else {
      this.head.reset();
      this.playStep = null;
    }
    app.setPatchParam(PATCH_PARAM_BY_ID.get('seqEnable')!, on ? 1 : 0);
    if (!on) app.setStepValues(new Map());
  }

  /** Another sequence is in the synth's memory. */
  lost(): void {
    this.head.reset();
  }

  /** The sequence in the synth's memory plays on from its first step. */
  restart(): void {
    if (this.playing) this.head.start();
  }

  /** A note from the synth's sequencer. */
  heard(note: number, at: number): void {
    this.head.heard(note, at);
  }

  watch(): void {
    this.timer ??= setInterval(() => this.tick(performance.now()), TICK_MS);
  }

  stopWatching(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.playStep = null;
    this.head.reset();
  }

  private tick(now: number): void {
    const at = this.playing ? this.head.at(now) : null;
    if (this.playStep !== (at?.step ?? null)) this.playStep = at?.step ?? null;
    if (!this.playing) return void (this.used && this.dropSettings());
    // Nothing goes to the synth in the middle of a job, which has put the sound's own values back.
    if (!at || app.jobRunning || app.namesProgress !== null) return;
    if (!usedSettings(this.settings()).length) return void (this.used && this.dropSettings());
    const ms = this.stepMs(at.step);
    const next = at.at + ms;
    if (Math.abs(this.preparedAt - next) < ms / 2) return;
    const step = (at.step + 1) % (this.held()?.length ?? 1);
    if (now < next - Math.min(LEAD_MS, ms * LEAD_SHARE) - this.changes(at.step, step) * MESSAGE_MS) return;
    this.preparedAt = next;
    this.prepare(step);
  }

  /** How many settings go out between two steps. */
  private changes(from: number, to: number): number {
    const before = valuesFor(this.settings(), from, patchValue);
    return [...valuesFor(this.settings(), to, patchValue)].filter(([id, value]) => value !== before.get(id)).length;
  }

  /** Gives the synth what a step needs. */
  private prepare(step: number): void {
    const settings = this.settings();
    this.used = usedSettings(settings).length > 0;
    const values = valuesFor(settings, step, patchValue);
    app.setStepValues(new Map([...values].filter(([id, value]) => value !== patchValue(id))));
  }

  private dropSettings(): void {
    this.used = false;
    app.setStepValues(new Map());
  }
}
