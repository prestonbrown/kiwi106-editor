// Which keys are down on the on-screen keyboard, one per finger or mouse.

export class HeldKeys {
  /** Notes sounding now. */
  down = $state.raw<ReadonlySet<number>>(new Set());
  /** The note under each pointer that began on a key; null while it is off the keys. */
  private pointers = new Map<number, number | null>();
  private noteOn: (note: number) => void;
  private noteOff: (note: number) => void;

  constructor(noteOn: (note: number) => void, noteOff: (note: number) => void) {
    this.noteOn = noteOn;
    this.noteOff = noteOff;
  }

  press(pointer: number, note: number): void {
    this.put(pointer, note);
  }

  /** A pressed pointer moves onto another key, or off the keys. Others are ignored. */
  slide(pointer: number, note: number | null): void {
    if (this.pointers.has(pointer)) this.put(pointer, note);
  }

  lift(pointer: number): void {
    if (this.pointers.delete(pointer)) this.settle();
  }

  releaseAll(): void {
    this.pointers.clear();
    this.settle();
  }

  private put(pointer: number, note: number | null): void {
    this.pointers.set(pointer, note);
    this.settle();
  }

  /** A note sounds as long as any pointer is on it. */
  private settle(): void {
    const next = new Set([...this.pointers.values()].filter((n) => n !== null));
    const before = this.down;
    this.down = next;
    for (const n of before) if (!next.has(n)) this.noteOff(n);
    for (const n of next) if (!before.has(n)) this.noteOn(n);
  }
}

/** The pointer handlers of one key, to spread on its element. */
export function keyEvents(held: HeldKeys, note: number) {
  return {
    onpointerdown(e: PointerEvent) {
      if (e.button !== 0) return;
      e.preventDefault();
      // A finger is tied to the key it lands on until this lets it slide to the others.
      const key = e.currentTarget as HTMLElement;
      if (key.hasPointerCapture(e.pointerId)) key.releasePointerCapture(e.pointerId);
      held.press(e.pointerId, note);
    },
    onpointerenter(e: PointerEvent) {
      // A mouse button let go outside the window is only seen once the pointer is back.
      if (e.buttons === 0) held.lift(e.pointerId);
      else held.slide(e.pointerId, note);
    },
    onpointerleave: (e: PointerEvent) => held.slide(e.pointerId, null),
  };
}

/**
 * Lets go of keys on everything that ends a press: the pointer lifting or being taken over by the system, anywhere
 * on the page, and the page losing the keyboard or going out of sight. The returned function stops listening and
 * lets go of the rest, for when the keyboard leaves the page.
 */
export function releaseOutside(held: HeldKeys, page: { window: EventTarget; document: EventTarget }): () => void {
  const off = new AbortController();
  const { signal } = off;
  const lift = (e: Event) => held.lift((e as PointerEvent).pointerId);
  const all = () => held.releaseAll();
  page.window.addEventListener('pointerup', lift, { signal });
  page.window.addEventListener('pointercancel', lift, { signal });
  page.window.addEventListener('blur', all, { signal });
  page.window.addEventListener('pagehide', all, { signal });
  page.document.addEventListener('visibilitychange', all, { signal });
  return () => {
    off.abort();
    all();
  };
}
