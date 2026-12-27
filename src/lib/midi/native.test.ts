import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Backend, NativeMidiPorts, pageOffset } from './native';
import { PortGoneError } from './transport';
import { DIN_BYTES_PER_SECOND } from './transport';

type Receive = (value: unknown) => void;

/** Stands in for the Rust side. Each command takes a turn of the event loop, like real IPC. */
class FakeBackend implements Backend {
  calls: [string, Record<string, unknown>][] = [];
  sent: number[][] = [];
  inputs = new Map<number, Receive>();
  closed: number[] = [];
  ports = { inputs: [{ id: 'i1', name: 'In' }], outputs: [{ id: 'o1', name: 'Out' }] };
  fail = new Map<string, string>();
  /** How long each midi_send takes, in turn. */
  sendDelays: number[] = [];
  rustNow = () => 1000;
  private next = 1;
  private busy = 0;
  private changed: Receive = () => {};
  private gone = new Set<number>();

  channel<T>(receive: (value: T) => void): unknown {
    return receive;
  }

  /** Waits until no command has been in flight for a few turns. */
  async settle(): Promise<void> {
    for (let quiet = 0; quiet < 3; quiet = this.busy ? 0 : quiet + 1) await new Promise((r) => setTimeout(r, 2));
  }

  async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    this.calls.push([command, args]);
    const delay = command === 'midi_send' ? (this.sendDelays.shift() ?? 0) : 0;
    this.busy++;
    await new Promise((r) => setTimeout(r, delay));
    this.busy--;
    const error = this.fail.get(command);
    // Tauri rejects with the command's error value, a string.
    if (error) throw error;
    const handled: Record<string, () => unknown> = {
      midi_now: () => this.rustNow(),
      midi_ports: () => this.ports,
      midi_reset: () => undefined,
      midi_watch: () => void (this.changed = args.onChange as Receive),
      midi_open_input: () => {
        this.inputs.set(this.next, args.onMessage as Receive);
        return this.next++;
      },
      midi_open_output: () => this.next++,
      midi_send: () => {
        if (this.gone.has(args.handle as number)) throw 'The MIDI port is gone';
        // An empty send only checks the port.
        if ((args.bytes as number[]).length) this.sent.push(args.bytes as number[]);
      },
      midi_close: () => void this.closed.push(args.handle as number),
    };
    return handled[command]() as T;
  }

  arrive(at: number, data: number[]): void {
    for (const receive of this.inputs.values()) receive({ at, data });
  }

  change(gone: number[] = []): void {
    this.changed({ ports: this.ports, gone });
  }

  /** The ports behind these handles go, but the page has not been told. */
  pull(...handles: number[]): void {
    for (const h of handles) this.gone.add(h);
  }
}

async function setup() {
  const backend = new FakeBackend();
  const ports = await NativeMidiPorts.create(backend);
  await ports.list();
  const errors: string[] = [];
  const transport = await ports.open('i1', 'o1', (e) => errors.push(e.message));
  return { backend, ports, transport, errors };
}

afterEach(() => vi.restoreAllMocks());

describe('pageOffset', () => {
  /** `trips` are [outward, return] delays in ms; the Rust clock is `skew` behind the page's. */
  async function measure(trips: [number, number][], skew: number) {
    let page = 0;
    const backend = {
      async invoke<T>() {
        const [out, back] = trips.shift() ?? [50, 0];
        page += out;
        const rust = page - skew;
        page += back;
        return rust as T;
      },
      channel: () => null,
    };
    return pageOffset(backend, () => page);
  }

  it('takes the fastest round trip', async () => {
    // Every trip is lopsided, so only the short one gets close.
    expect(await measure([[40, 0], [0, 30], [0.2, 0.2], [25, 1]], 500)).toBeCloseTo(500, 5);
  });

  it('works when the Rust clock is ahead', async () => {
    expect(await measure([[1, 1]], -7_000_000)).toBeCloseTo(-7_000_000, 5);
  });

  it('is within half the fastest trip', async () => {
    expect(Math.abs((await measure([[6, 0]], 100)) - 100)).toBeLessThanOrEqual(3);
  });
});

describe('native ports', () => {
  it('stamps messages with when Rust got them, on the page clock', async () => {
    const backend = new FakeBackend();
    vi.spyOn(performance, 'now').mockReturnValue(5000);
    const ports = await NativeMidiPorts.create(backend);
    const got: [number[], number][] = [];
    ports.listen('i1', (bytes, at) => got.push([[...bytes], at]), () => {});
    await backend.settle();
    vi.spyOn(performance, 'now').mockReturnValue(9999);
    backend.arrive(1200, [0xf8]);
    // Rust said 1000 when the page said 5000.
    expect(got).toEqual([[[0xf8], 5200]]);
  });

  it('delivers to the transport every message in order', async () => {
    const { backend, transport } = await setup();
    const got: number[][] = [];
    transport.onMessage((b) => got.push([...b]));
    backend.arrive(1, [0x90, 1, 2]);
    backend.arrive(2, [0xf0, 3, 0xf7]);
    expect(got).toEqual([[0x90, 1, 2], [0xf0, 3, 0xf7]]);
  });

  it('keeps sends in order however long each takes', async () => {
    const { backend, transport } = await setup();
    backend.sendDelays = [20, 0, 5, 0];
    const bytes = Uint8Array.of(0x90, 0, 0);
    for (let i = 0; i < 4; i++) {
      bytes[1] = i;
      transport.send(bytes);
    }
    await transport.drain();
    expect(backend.sent.map((m) => m[1])).toEqual([0, 1, 2, 3]);
  });

  it('paces drain by the DIN cable', async () => {
    const { transport } = await setup();
    const start = performance.now();
    transport.send(new Uint8Array(DIN_BYTES_PER_SECOND / 10));
    await transport.drain();
    expect(performance.now() - start).toBeGreaterThanOrEqual(99);
  });

  it('leaves a pause after each SysEx message', async () => {
    const { transport } = await setup();
    const start = performance.now();
    for (let i = 0; i < 20; i++) {
      transport.send(Uint8Array.of(0xf0, 0, 0xf7));
      await transport.drain();
    }
    expect(performance.now() - start).toBeGreaterThanOrEqual(20 * 1.5);
  });

  it('reports a failed send and fails the drain, once', async () => {
    const { backend, transport, errors } = await setup();
    backend.fail.set('midi_send', 'unplugged');
    transport.send(Uint8Array.of(0xf8));
    await expect(transport.drain()).rejects.toThrow('unplugged');
    expect(errors).toEqual(['unplugged']);
    backend.fail.clear();
    await expect(transport.drain()).resolves.toBeUndefined();
  });

  it('does not fail a write for an earlier send that failed', async () => {
    const { backend, transport, errors } = await setup();
    backend.fail.set('midi_send', 'busy');
    transport.send(Uint8Array.of(0x90, 60, 1));
    await backend.settle();
    backend.fail.clear();
    transport.send(Uint8Array.of(0xf0, 1, 0xf7));
    await expect(transport.drain()).resolves.toBeUndefined();
    expect(errors).toEqual(['busy']);
  });

  it('sends what is queued before closing both ports', async () => {
    const { backend, transport } = await setup();
    transport.send(Uint8Array.of(0x80, 60, 0));
    transport.close();
    transport.send(Uint8Array.of(0x90, 60, 1));
    await backend.settle();
    expect(backend.sent).toEqual([[0x80, 60, 0]]);
    const commands = backend.calls.map((c) => c[0]);
    expect(commands.slice(commands.indexOf('midi_send'))).toEqual(['midi_send', 'midi_close', 'midi_close']);
    expect(backend.closed).toEqual([1, 2]);
  });

  it('asks for SysEx from the synth and not from a clock source', async () => {
    const { backend, ports } = await setup();
    ports.listen('i2', () => {}, () => {});
    await backend.settle();
    const opens = backend.calls.filter((c) => c[0] === 'midi_open_input');
    expect(opens.map(([, a]) => [a.id, a.sysex])).toEqual([['i1', true], ['i2', false]]);
  });

  it('closes the input again when the output will not open', async () => {
    const { backend, ports } = await setup();
    backend.fail.set('midi_open_output', 'busy');
    await expect(ports.open('i1', 'o1', () => {})).rejects.toThrow('busy');
    expect(backend.closed).toEqual([3]);
  });

  it('closes a listened input even when stopped before it opened', async () => {
    const backend = new FakeBackend();
    const ports = await NativeMidiPorts.create(backend);
    const got: unknown[] = [];
    ports.listen('i1', (b) => got.push(b), () => {})();
    await backend.settle();
    backend.arrive(1, [0xf8]);
    expect(got).toEqual([]);
    expect(backend.closed).toEqual([1]);
  });

  it('reports an input it cannot listen to', async () => {
    const backend = new FakeBackend();
    const ports = await NativeMidiPorts.create(backend);
    backend.fail.set('midi_open_input', 'gone');
    const errors: string[] = [];
    ports.listen('i1', () => {}, (e) => errors.push(e.message));
    await backend.settle();
    expect(errors).toEqual(['gone']);
  });

  it('closes leftovers from an earlier load and passes on port changes', async () => {
    const { backend, ports } = await setup();
    expect(backend.calls[0][0]).toBe('midi_reset');
    const seen = vi.fn();
    ports.onChange(seen);
    backend.change();
    expect(seen).toHaveBeenCalledOnce();
  });
});

describe('a port that goes while open', () => {
  async function opened() {
    const backend = new FakeBackend();
    const ports = await NativeMidiPorts.create(backend);
    const errors: Error[] = [];
    // The input gets handle 1, the output handle 2.
    const transport = await ports.open('i1', 'o1', (e) => errors.push(e));
    return { backend, ports, transport, errors };
  }

  it.each([['input', 1], ['output', 2]])('is reported once when the %s goes', async (_, handle) => {
    const { backend, transport, errors } = await opened();
    backend.change([handle]);
    backend.change([handle]);
    await backend.settle();
    expect(errors).toEqual([new PortGoneError()]);
    expect(errors[0]).toBeInstanceOf(PortGoneError);
    await expect(transport.drain()).rejects.toBeInstanceOf(PortGoneError);
    transport.send(Uint8Array.of(0xf8));
    await backend.settle();
    expect(backend.sent).toEqual([]);
  });

  it('is noticed by the send that finds it, before any report', async () => {
    const { backend, transport, errors } = await opened();
    backend.pull(2);
    transport.send(Uint8Array.of(0xf0, 1, 0xf7));
    await expect(transport.drain()).rejects.toBeInstanceOf(PortGoneError);
    expect(errors).toEqual([new PortGoneError()]);
  });

  it('fails a write that was still on the cable', async () => {
    const { backend, transport } = await opened();
    transport.send(new Uint8Array(DIN_BYTES_PER_SECOND / 20));
    const written = transport.drain();
    await new Promise((r) => setTimeout(r, 10));
    backend.pull(2);
    await expect(written).rejects.toBeInstanceOf(PortGoneError);
  });

  it('fails the drain of a closed transport, so nothing unsent counts as written', async () => {
    const { transport } = await opened();
    transport.close();
    transport.send(Uint8Array.of(0xf8));
    await expect(transport.drain()).rejects.toThrow('closed');
  });

  it('tells a listener, even when the news beats the open', async () => {
    const backend = new FakeBackend();
    const ports = await NativeMidiPorts.create(backend);
    const errors: Error[] = [];
    backend.change([1]);
    ports.listen('i1', () => {}, (e) => errors.push(e));
    await backend.settle();
    expect(errors).toEqual([new PortGoneError()]);
  });

  it('tells nobody who already let go', async () => {
    const { backend, ports, transport, errors } = await opened();
    ports.listen('i1', () => {}, (e) => errors.push(e))();
    transport.close();
    await backend.settle();
    backend.change([1, 2, 3]);
    expect(errors).toEqual([]);
  });
});
