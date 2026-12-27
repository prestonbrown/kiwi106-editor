/** How long a first press waits for the second. */
export const ARMED_MS = 4000;
/** A second press sooner than this is a double-click, which confirms nothing. */
export const DOUBLE_CLICK_MS = 400;

/** A button that acts on the second press: armed for one thing at a time, and not for long. */
export class Confirm {
  private what = $state.raw<unknown>(null);
  private at = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  armed(what: unknown): boolean {
    return this.what === what;
  }

  /** True when this press is the second one. */
  press(what: unknown): boolean {
    const now = performance.now();
    if (this.armed(what)) {
      if (now - this.at < DOUBLE_CLICK_MS) return false;
      this.disarm();
      return true;
    }
    this.disarm();
    this.what = what;
    this.at = now;
    this.timer = setTimeout(() => this.disarm(), ARMED_MS);
    return false;
  }

  disarm(): void {
    clearTimeout(this.timer);
    this.what = null;
  }
}
