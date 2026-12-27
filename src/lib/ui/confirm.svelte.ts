/** A button that acts on the second press: armed for one thing at a time, and not for long. */
export class Confirm {
  private what = $state.raw<unknown>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly ms: number) {}

  armed(what: unknown): boolean {
    return this.what === what;
  }

  /** True when this press is the second one. */
  press(what: unknown): boolean {
    const second = this.armed(what);
    this.disarm();
    if (!second) {
      this.what = what;
      this.timer = setTimeout(() => this.disarm(), this.ms);
    }
    return second;
  }

  disarm(): void {
    clearTimeout(this.timer);
    this.what = null;
  }
}
