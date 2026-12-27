// Undo and redo for parameter changes. A step holds what changed, not the whole patch.

export interface Change {
  id: string;
  before: number;
  after: number;
}
export type Values = [id: string, value: number][];

/** Changes to one control this close together are one step. */
const JOIN_MS = 600;

let gestures = 0;
/** An id for one drag, which makes all its moves one step. */
export const newGesture = (): number => ++gestures;

interface Step {
  changes: Change[];
  /** The drag that made it, if a drag did. */
  gesture?: number;
}

export class History {
  private steps: Step[] = [];
  private at = 0;
  private lastKey: string | null = null;
  private lastTime = 0;

  get canUndo(): boolean {
    return this.at > 0;
  }

  get canRedo(): boolean {
    return this.at < this.steps.length;
  }

  /**
   * `key` names the control; changes with a null key never join. A drag passes its `gesture`, and joins only
   * its own step, however much time has passed and whatever other fingers have done meanwhile.
   */
  record(changes: Change[], key: string | null, now: number, gesture?: number): void {
    this.steps.length = this.at;
    const into = gesture === undefined ? this.recent(key, now) : this.stepOf(gesture, changes);
    if (into < 0) this.at = this.steps.push({ changes: changes.map((c) => ({ ...c })), gesture });
    else this.join(into, changes);
    this.lastKey = gesture === undefined ? key : null;
    this.lastTime = now;
  }

  /** The last step, if the same control made it a moment ago. */
  private recent(key: string | null, now: number): number {
    return key !== null && key === this.lastKey && now - this.lastTime <= JOIN_MS ? this.at - 1 : -1;
  }

  /** The drag's step, unless a later step has changed one of these settings since. */
  private stepOf(gesture: number, changes: Change[]): number {
    for (let i = this.at - 1; i >= 0; i--) {
      if (this.steps[i].gesture === gesture) return i;
      if (this.steps[i].changes.some((s) => changes.some((c) => c.id === s.id))) return -1;
    }
    return -1;
  }

  private join(index: number, changes: Change[]): void {
    const step = this.steps[index].changes;
    for (const c of changes) {
      const known = step.find((s) => s.id === c.id);
      if (known) known.after = c.after;
      else step.push({ ...c });
    }
    if (step.every((c) => c.before === c.after)) {
      this.steps.splice(index, 1);
      this.at--;
    }
  }

  undo(): Values | null {
    if (!this.canUndo) return null;
    this.lastKey = null;
    return this.steps[--this.at].changes.map((c) => [c.id, c.before]);
  }

  redo(): Values | null {
    if (!this.canRedo) return null;
    this.lastKey = null;
    return this.steps[this.at++].changes.map((c) => [c.id, c.after]);
  }
}
