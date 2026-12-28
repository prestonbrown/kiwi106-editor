// What choosing and finding patches in the Library come to.

import { getPatchName } from '../../protocol/patch';

/** The patches of the synth's own memory, as against those of the file open on one side. */
export const SYNTH = -1;

/** A patch on the page: which list it is in, SYNTH or the side showing the file, and its slot there. */
export interface Spot {
  source: number;
  index: number;
}

/** Everything from one slot to another in the order they are listed, both included. */
export function range(order: readonly number[], from: number, to: number): number[] {
  const [a, b] = [order.indexOf(from), order.indexOf(to)];
  return a < 0 || b < 0 ? [to] : order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The slots whose patch name holds `query`, whatever its case. */
export function find(patch: (index: number) => Uint8Array | null, count: number, query: string): number[] {
  const wanted = query.toLowerCase();
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const p = patch(i);
    if (p && getPatchName(p).toLowerCase().includes(wanted)) out.push(i);
  }
  return out;
}

/** A name in three parts: before the first match, the match, and after it. */
export function lit(name: string, query: string): [string, string, string] {
  const at = name.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return [name, '', ''];
  return [name.slice(0, at), name.slice(at, at + query.length), name.slice(at + query.length)];
}
