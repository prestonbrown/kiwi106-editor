// Errors nothing was ready for, kept on screen with what a bug report needs.

import { VERSION } from './about';
import { reportText } from './report';
import { app } from './state.svelte';

/** Browser notices that arrive as errors and mean nothing is wrong. */
const HARMLESS = /ResizeObserver loop/;

const describe = (e: unknown) => (e instanceof Error ? (e.stack?.includes(e.message) ? e.stack : `${e.message}\n${e.stack ?? ''}`) : String(e));

class Crash {
  /** The latest unexpected error, or empty. */
  error = $state('');

  report(e: unknown): void {
    const text = describe(e);
    if (!HARMLESS.test(text)) this.error = text;
  }

  /** Listens for whatever nothing else caught. */
  install(target: Window): void {
    target.addEventListener('error', (e) => this.report(e.error ?? e.message));
    target.addEventListener('unhandledrejection', (e) => this.report(e.reason));
  }

  details(): string {
    const name = (list: { id: string; name: string }[], id: string) => list.find((p) => p.id === id)?.name ?? '';
    const d = app.device;
    return reportText({
      version: VERSION,
      userAgent: navigator.userAgent,
      error: this.error,
      inputs: app.inputs.map((p) => p.name),
      outputs: app.outputs.map((p) => p.name),
      chosenInput: name(app.inputs, app.inputId),
      chosenOutput: name(app.outputs, app.outputId),
      synth: d ? `${app.transportName}, firmware ${d.programVersion}, device ID ${d.deviceId + 1}` : '',
      log: app.log,
    });
  }
}
export const crash = new Crash();
