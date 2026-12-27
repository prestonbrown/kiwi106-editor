// Reads what is typed into a value or patch number box.

import { PATCHES_PER_GROUP } from '../../protocol/patch';

const NUMBER = /^[+-]?\d+(\.\d+)?$/;
const PERCENT = /^(\d+(?:\.\d+)?)\s*%$/;

/**
 * The setting for typed text, or null if it is not a value. `shown` is the number the editor shows for a
 * setting, when that differs from the setting itself; the closest one wins.
 */
export function parseEntry(text: string, max: number, shown?: (v: number) => number): number | null {
  const t = text.trim();
  const percent = PERCENT.exec(t);
  if (percent) return Math.round((Math.min(100, +percent[1]) / 100) * max);
  if (!NUMBER.test(t)) return null;
  const n = +t;
  if (!shown) return n < 0 ? null : Math.min(max, Math.round(n));
  let best = 0;
  for (let v = 1; v <= max; v++) if (Math.abs(shown(v) - n) < Math.abs(shown(best) - n)) best = v;
  return best;
}

/** Slot for a patch number typed as group, bank and patch, each 1-8: "123" or "1-2-3". */
export function parsePatchNumber(text: string): number | null {
  const m = /^([1-8])[\s.-]?([1-8])[\s.-]?([1-8])$/.exec(text.trim());
  if (!m) return null;
  return (+m[1] - 1) * PATCHES_PER_GROUP + (+m[2] - 1) * 8 + (+m[3] - 1);
}
