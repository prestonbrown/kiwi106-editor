// The sound coming back from the synth: a browser audio input, or the virtual synth in demo mode.

import type { VirtualKiwi } from '../midi/simulator';

const DEVICE_KEY = 'kiwi106.audioInput';
const HISTORY = 32768;

class AudioIn {
  devices = $state<{ id: string; name: string }[]>([]);
  deviceId = $state(localStorage.getItem(DEVICE_KEY) ?? '');
  on = $state(false);
  error = $state('');
  sampleRate = 48000;

  private demo: VirtualKiwi | null = null;
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private readonly history = new Float32Array(HISTORY);

  startDemo(synth: VirtualKiwi): void {
    this.stop();
    this.demo = synth;
    this.sampleRate = 48000;
    this.on = true;
  }

  async start(deviceId = this.deviceId): Promise<void> {
    this.stop();
    this.error = '';
    // Voice-call processing would level out the differences being measured.
    const plain = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...plain, ...(deviceId && { deviceId: { exact: deviceId } }) } });
    } catch (e) {
      this.error = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Audio input is blocked for this page.' : 'That audio input would not open.';
      return;
    }
    this.context = new AudioContext();
    this.sampleRate = this.context.sampleRate;
    this.analyser = new AnalyserNode(this.context, { fftSize: HISTORY });
    this.context.createMediaStreamSource(this.stream).connect(this.analyser);
    await this.context.resume();
    // Input names are hidden until the page has been allowed to listen.
    const all = await navigator.mediaDevices.enumerateDevices();
    this.devices = all.filter((d) => d.kind === 'audioinput').map((d) => ({ id: d.deviceId, name: d.label || 'Audio input' }));
    this.deviceId = this.stream.getAudioTracks()[0].getSettings().deviceId ?? deviceId;
    localStorage.setItem(DEVICE_KEY, this.deviceId);
    this.on = true;
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close();
    this.stream = this.context = this.analyser = this.demo = null;
    this.on = false;
  }

  /** The latest `n` samples, up to HISTORY. */
  latest(n: number): Float32Array {
    if (this.demo) return this.demo.render(n, this.sampleRate, performance.now() / 1000);
    if (!this.analyser) return new Float32Array(n);
    this.analyser.getFloatTimeDomainData(this.history);
    return this.history.slice(HISTORY - n);
  }
}

export const audioIn = new AudioIn();
