import { describe, expect, it } from 'vitest';
import { ClockRelay } from './clock';
// The same cases drive the Rust relay (src-tauri/src/relay.rs), so the two behave alike.
import shared from './clock-cases.json';

interface Arp {
  /** The arpeggiator's own tick count when the case begins. */
  from: number;
  ticks: number;
  step?: number;
  /** The source tick that never reaches the synth. */
  lose?: number;
  /** Where each note fell, in ticks after the beat. */
  landed: number[];
}

interface Step {
  ticks?: number;
  ms?: number;
  tempo?: number;
  wait?: number;
  in?: number[];
  after?: number;
  note?: { after: number; step: number };
  arp?: Arp;
  clear?: boolean;
  sent?: number[];
  count?: number;
  running?: boolean;
  bpm?: number | null;
  beat?: boolean | null;
}

function run(steps: Step[]) {
  const sent: number[] = [];
  const relay = new ClockRelay((b) => sent.push(...b));
  let now = 1000;
  const tick = (ms: number) => relay.handle([0xf8], (now += ms));

  // An arpeggiator that steps on every `step`th tick it is sent, starting from whatever count it holds.
  function arpeggiate({ from, ticks, step = 6, lose }: Arp): number[] {
    let heard = from;
    const landed: number[] = [];
    for (let i = 0; i < ticks; i++) {
      sent.length = 0;
      tick(shared.tickMs);
      if (i === lose || !sent.includes(0xf8)) continue;
      if (++heard % step === 0) {
        landed.push(relay.count % step);
        relay.arpNote(now + 5, step);
      }
    }
    return landed;
  }

  steps.forEach((s, i) => {
    const where = `step ${i}`;
    if (s.ticks !== undefined) {
      const ms = s.tempo ? 60000 / 24 / s.tempo : (s.ms ?? shared.tickMs);
      for (let n = 0; n < s.ticks; n++) tick(ms);
    }
    if (s.wait !== undefined) now += s.wait;
    if (s.in) relay.handle(s.in, now + (s.after ?? 0));
    if (s.note) relay.arpNote(now + s.note.after, s.note.step);
    if (s.arp) expect(arpeggiate(s.arp), where).toEqual(s.arp.landed);
    if (s.clear) sent.length = 0;
    if (s.sent) expect(sent.splice(0), where).toEqual(s.sent);
    if (s.count !== undefined) expect(relay.count, where).toBe(s.count);
    if (s.running !== undefined) expect(relay.running, where).toBe(s.running);
    if (s.bpm === null) expect(relay.bpm, where).toBeNull();
    else if (s.bpm !== undefined) expect(relay.bpm, where).toBeCloseTo(s.bpm, 1);
    if (s.beat !== undefined) expect(relay.beatEdge, where).toBe(s.beat);
  });
}

describe('ClockRelay', () => {
  it.each(shared.cases)('$name', ({ steps }) => run(steps as Step[]));
});
