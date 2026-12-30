// The firmware update under way. From the moment the person is told to switch the synth off until
// they say it has restarted, nothing may be sent to it: up to 2.04, MIDI that arrives while the
// synth starts can damage its memory.

import type { Backend } from '../midi/native';
import { inDesktopApp } from '../midi/ports';
import { type Firmware, readFirmware } from '../protocol/firmware';
import { app } from '../state.svelte';

/** Bytes a second that src-tauri/src/firmware.rs sends. */
const RATE = 2600;

export type Step = 'closed' | 'choose' | 'prepare' | 'load' | 'sending' | 'check' | 'restart' | 'done';

/** What this system can do: nothing until asked, then as `support` in firmware.rs says. */
export type Support = '' | 'ready' | 'unsupported' | 'mobile' | 'browser';

export interface Versions {
  program: string;
  boot: string;
}

type Progress = { state: 'sending'; sent: number } | { state: 'done' } | { state: 'failed'; error: string };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const versionsNow = (): Versions | null =>
  app.device && !app.demo && app.status === 'connected' ? { program: app.device.programVersion, boot: app.device.bootloaderVersion } : null;

export class FirmwareJob {
  step = $state<Step>('closed');
  support = $state<Support>(inDesktopApp() ? '' : 'browser');
  /** The files to send, the boot loader first. */
  files = $state.raw<Firmware[]>([]);
  /** Why chosen files were not taken. */
  refused = $state.raw<string[]>([]);
  /** The id of the output the synth is on. */
  output = $state('');
  /** Which of `files` is being loaded. */
  index = $state(0);
  sent = $state(0);
  /** The file has to be sent again: it failed, or the synth did not show that it arrived. */
  again = $state(false);
  error = $state('');
  before = $state.raw<Versions | null>(null);
  after = $state.raw<Versions | null>(null);
  connecting = $state(false);

  constructor(private readonly backend: () => Promise<Backend> = async () => (await import('../midi/tauri')).tauriBackend) {}

  get file(): Firmware | undefined {
    return this.files[this.index];
  }

  get secondsLeft(): number {
    return Math.ceil(((this.file?.bytes.length ?? 0) - this.sent) / RATE);
  }

  /** Why the update cannot begin yet, or nothing. */
  get blocked(): string {
    if (app.synthBusy) return 'Wait until the editor has finished with the synth.';
    if (app.savedBuffers) return 'Put the pattern and sequence back first (see Sequence).';
    if (app.library.unsaved) return 'Write or discard your library changes first.';
    return '';
  }

  async findSupport(): Promise<void> {
    if (this.support) return;
    this.support = await (await this.backend()).invoke<Support>('firmware_support');
  }

  async open(): Promise<void> {
    this.files = [];
    this.refused = [];
    this.error = '';
    this.again = false;
    this.index = 0;
    this.after = null;
    this.before = versionsNow();
    this.step = 'choose';
    await app.listPorts();
    this.output = app.outputId || (app.outputs.length === 1 ? app.outputs[0].id : '');
  }

  /** Takes each file that checks out, in place of one of the same kind chosen before. */
  async add(chosen: readonly File[]): Promise<void> {
    const refused: string[] = [];
    const taken: Firmware[] = [];
    for (const file of chosen) {
      try {
        const firmware = readFirmware(new Uint8Array(await file.arrayBuffer()), file.name);
        if (taken.some((f) => f.kind === firmware.kind)) throw new Error('Choose only one file of each kind.');
        taken.push(firmware);
      } catch (e) {
        refused.push(`${file.name}: ${message(e)}`);
      }
    }
    this.refused = refused;
    const kept = this.files.filter((f) => !taken.some((t) => t.kind === f.kind));
    this.files = [...kept, ...taken].sort((a, b) => a.kind.localeCompare(b.kind));
  }

  prepare(): void {
    if (this.files.length) this.step = 'prepare';
  }

  choose(): void {
    this.step = 'choose';
  }

  /** Whether the step before this one can be shown again: nothing has been sent since. */
  get canGoBack(): boolean {
    return this.step === 'load' && !this.again;
  }

  /** The synth may be in load mode, or starting, so it stays let go of. */
  back(): void {
    if (!this.canGoBack) return;
    if (this.index === 0) this.step = 'prepare';
    else {
      this.index--;
      this.step = 'check';
    }
  }

  /** Lets go of the synth, and only then asks the person to switch it off. */
  async start(): Promise<void> {
    if (this.step !== 'prepare' || !this.output || this.blocked) return;
    this.before ??= versionsNow();
    await app.silence();
    this.index = 0;
    this.again = false;
    this.step = 'load';
  }

  /** The person says the synth is in load mode. */
  async send(): Promise<void> {
    const file = this.file;
    if (this.step !== 'load' || !file) return;
    this.step = 'sending';
    this.sent = 0;
    this.error = '';
    try {
      const backend = await this.backend();
      await new Promise<void>((resolve, reject) => {
        const onProgress = backend.channel<Progress>((p) => {
          if (p.state === 'sending') this.sent = p.sent;
          else if (p.state === 'done') resolve();
          else reject(new Error(p.error));
        });
        backend.invoke('firmware_send', { id: this.output, bytes: Array.from(file.bytes), onProgress }).catch(reject);
      });
      this.step = 'check';
    } catch (e) {
      this.error = message(e);
      this.again = true;
      this.step = 'load';
      // The interface may have been plugged in again under another number.
      await app.listPorts();
      if (!app.outputs.some((p) => p.id === this.output)) this.output = '';
    }
  }

  /** Whether the synth's SAVE light stayed on. */
  light(on: boolean): void {
    if (this.step !== 'check') return;
    this.again = !on;
    if (on && this.index + 1 === this.files.length) this.step = 'restart';
    else {
      if (on) this.index++;
      this.step = 'load';
    }
  }

  /** The person says the synth has restarted. */
  async restarted(): Promise<void> {
    if (this.step !== 'restart') return;
    app.unsilence();
    this.step = 'done';
    await this.reconnect();
  }

  async reconnect(): Promise<void> {
    this.connecting = true;
    try {
      await app.connect();
      this.after = versionsNow();
    } finally {
      this.connecting = false;
    }
  }

  close(): void {
    if (this.step === 'sending') return;
    app.unsilence();
    this.step = 'closed';
  }
}

export const firmwareJob = new FirmwareJob();
