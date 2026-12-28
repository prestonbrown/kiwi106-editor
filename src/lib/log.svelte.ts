// The log of messages to and from the synth, and notes about what happened.

export interface LogEntry {
  at: number;
  dir: 'in' | 'out' | 'note';
  text: string;
}

const LOG_LIMIT = 500;

export function hex(bytes: Uint8Array, max = 48): string {
  const parts = Array.from(bytes.subarray(0, max), (b) => b.toString(16).padStart(2, '0'));
  return parts.join(' ') + (bytes.length > max ? ` … (${bytes.length} bytes)` : '');
}

export function logTime(e: LogEntry): string {
  const d = new Date(performance.timeOrigin + e.at);
  return d.toLocaleTimeString(undefined, { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

export class Log {
  entries = $state.raw<LogEntry[]>([]);

  note(text: string): void {
    this.push({ at: performance.now(), dir: 'note', text });
  }

  push(e: LogEntry): void {
    const next = this.entries.length >= LOG_LIMIT ? this.entries.slice(-LOG_LIMIT + 1) : this.entries.slice();
    next.push(e);
    this.entries = next;
  }
}
