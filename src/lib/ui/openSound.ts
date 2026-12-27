import { parseSyx } from '../protocol/syxfile';
import { app } from '../state.svelte';

/** Starts the demo synth and loads the .syx a link names, such as `?demo&sound=../learn/sysex/pad.syx`. Only files on this site open. */
export async function openDemo(sound: string | null): Promise<void> {
  await app.connectDemo();
  if (!sound) return;
  try {
    const url = new URL(sound, location.href);
    if (url.origin !== location.origin) throw new Error('That sound is on another site');
    const reply = await fetch(url);
    if (!reply.ok) throw new Error(`No sound file at ${url.pathname}`);
    const { patches, sequence } = parseSyx(new Uint8Array(await reply.arrayBuffer()));
    // The sequence goes first: a patch that starts the sequencer plays whatever is loaded.
    if (sequence && !(await app.loadSequence(sequence))) return;
    const single = patches.find((p) => p.index === null);
    if (single) await app.auditionPatch(single.data, null);
  } catch (e) {
    app.fail(e);
  }
}
