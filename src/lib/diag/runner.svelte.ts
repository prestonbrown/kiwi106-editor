// Runs the six-voice test on the connected synth and keeps the last result.

import { readSaved } from '../saved';
import { app } from '../state.svelte';
import { audioIn } from './audio.svelte';
import { levelDb, pitchHz } from './signal';
import { type Phase, type Reading, TEST_NOTE, testVoices, type VoiceReport } from './voices';

const RESULT_KEY = 'kiwi106.voiceTest.2';
const SETTLE_MS = 350;
const HOLD_MS = 380;
const GAP_MS = 220;
const LISTEN_S = 0.2;

interface Saved extends VoiceReport {
  at: number;
  demo: boolean;
}

class Stopped extends Error {}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

class VoiceTest {
  running = $state(false);
  phase = $state<Phase>('waveform');
  /** Note of the round now playing, from 1. */
  count = $state(1);
  error = $state('');
  last = $state.raw<Saved | null>(readSaved<Saved | null>(RESULT_KEY, null));
  private stopping = false;

  stop(): void {
    this.stopping = true;
  }

  async run(): Promise<void> {
    const client = app.client;
    if (!client || !audioIn.on || this.running || app.jobRunning) return;
    this.running = true;
    this.stopping = false;
    this.error = '';
    await app.exclusive(async () => {
      let before: Uint8Array | null = null;
      try {
        before = await client.getEditBuffer();
        app.pitchBend(0);
        const report = await testVoices({
          background: () => this.listen(),
          load: async (patch) => {
            await client.sendEditBuffer(patch);
            await wait(SETTLE_MS);
          },
          play: () => this.play(),
          progress: (phase, count) => {
            if (this.stopping) throw new Stopped();
            Object.assign(this, { phase, count });
          },
        });
        if (!report) {
          this.error = 'No sound heard. Check the audio input and the volume.';
          return;
        }
        this.last = { at: Date.now(), demo: app.demo, ...report };
        localStorage.setItem(RESULT_KEY, JSON.stringify(this.last));
      } catch (e) {
        if (e instanceof Stopped) return;
        app.fail(e);
        this.error = 'The synth stopped answering.';
      } finally {
        if (before) await client.sendEditBuffer(before).catch((e) => app.fail(e));
      }
    });
    this.running = false;
  }

  private listen(): Reading {
    const x = audioIn.latest(Math.round(audioIn.sampleRate * LISTEN_S));
    return { db: levelDb(x), hz: pitchHz(x, audioIn.sampleRate) };
  }

  private async play(): Promise<Reading> {
    app.noteOn(TEST_NOTE);
    try {
      await wait(HOLD_MS);
      return this.listen();
    } finally {
      app.noteOff(TEST_NOTE);
      await wait(GAP_MS);
    }
  }
}

export const voiceTest = new VoiceTest();
