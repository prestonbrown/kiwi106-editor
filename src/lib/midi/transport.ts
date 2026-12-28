// A byte pipe to one synth. WebMidiTransport and NativeTransport (native.ts) are the real things;
// the simulator implements the same interface so the editor and the tests run without hardware.

export type MessageListener = (bytes: Uint8Array, timestamp: number) => void;

/** A port was unplugged, or the program behind it quit, while it was open. */
export class PortGoneError extends Error {
  constructor() {
    super('MIDI port disconnected');
  }
}

export interface Transport {
  readonly name: string;
  send(bytes: Uint8Array): void;
  /** Resolves once everything sent so far has left the computer, as far as the platform can tell. */
  drain(): Promise<void>;
  onMessage(listener: MessageListener): () => void;
  close(): void;
}

export interface PortPair {
  input: MIDIInput;
  output: MIDIOutput;
}

/** Bytes per second on a 5-pin DIN MIDI cable: 31250 baud, 10 bits per byte. */
export const DIN_BYTES_PER_SECOND = 3125;

/** SysEx back to back at the cable's full rate loses bytes on the way to the synth, which plays the rest as notes.
    See docs/kiwi-106-field-notes.md. */
export const PAUSE_AFTER_SYSEX_MS = 4;

/** Time a message takes on the cable, with the pause it needs after it. */
export const cableMs = (length: number, sysex: boolean): number => (length / DIN_BYTES_PER_SECOND) * 1000 + (sysex ? PAUSE_AFTER_SYSEX_MS : 0);

/** Tracks when the cable finishes, so long transfers can be paced: no MIDI API has flow control. */
export class DinPacer {
  private busyUntil = 0;

  /** Call once the bytes have been handed to the port. */
  sent(bytes: ArrayLike<number>): void {
    this.busyUntil = Math.max(performance.now(), this.busyUntil) + cableMs(bytes.length, bytes[0] === 0xf0);
  }

  async drain(): Promise<void> {
    const wait = this.busyUntil - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

export class WebMidiTransport implements Transport {
  readonly name: string;
  private listeners = new Set<MessageListener>();
  private readonly pacer = new DinPacer();
  private readonly handler = (e: MIDIMessageEvent) => {
    if (!e.data) return;
    for (const l of this.listeners) l(e.data, e.timeStamp);
  };

  constructor(private readonly ports: PortPair) {
    this.name = ports.output.name ?? 'MIDI';
    ports.input.addEventListener('midimessage', this.handler as EventListener);
  }

  send(bytes: Uint8Array): void {
    this.ports.output.send(bytes);
    this.pacer.sent(bytes);
  }

  drain(): Promise<void> {
    return this.pacer.drain();
  }

  onMessage(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.ports.input.removeEventListener('midimessage', this.handler as EventListener);
    this.listeners.clear();
  }
}
