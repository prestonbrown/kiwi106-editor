// How the arrow keys, the wheel and a drag move a fader's value.

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
/** Settings with more values than this move in bigger steps, unless Shift is held. */
const FINE_RANGE = 255;
const KEY_STEP = 16;
const WHEEL_STEP = 48;
const FINE_DRAG = 0.1;

const stepSize = (coarse: number, max: number, shift: boolean) => (max > FINE_RANGE && !shift ? coarse : 1);

/** The value after a key press, or null when the key does not move a fader. */
export function stepByKey(e: { key: string; shiftKey: boolean }, value: number, max: number): number | null {
  const step = stepSize(KEY_STEP, max, e.shiftKey);
  const big = Math.max(1, Math.round(max / 10));
  const moves: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: big, PageDown: -big };
  if (e.key in moves) return clamp(value + moves[e.key], max);
  if (e.key === 'Home') return max;
  if (e.key === 'End') return 0;
  return null;
}

/** The value after one wheel notch. With Shift held, browsers report the wheel as sideways movement. */
export function stepByWheel(e: { deltaX: number; deltaY: number; shiftKey: boolean }, value: number, max: number): number {
  const turned = e.deltaY || e.deltaX;
  return clamp(value - Math.sign(turned) * stepSize(WHEEL_STEP, max, e.shiftKey), max);
}

/** The value after the pointer moves up by `moved` of `travel` pixels. Not clamped, so a drag past the end can come back. */
export function dragBy(value: number, moved: number, travel: number, max: number, fine: boolean): number {
  return value + (moved / travel) * max * (fine ? FINE_DRAG : 1);
}
