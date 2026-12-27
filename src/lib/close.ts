// The desktop window closes without asking the page, so the desktop side is told when closing
// would lose something, and then asks here before it closes (src-tauri/src/close.rs).

import type { Backend } from './midi/native';

/**
 * `prepare` makes closing safe, and answers false if something would still be lost. Returns the
 * function that says whether there is anything to lose.
 */
export async function guardClose(backend: Backend, prepare: () => Promise<boolean>): Promise<(held: boolean) => void> {
  const onClose = backend.channel<null>(() => {
    void prepare().then((safe) => (safe ? undefined : backend.invoke('close_keep_open')));
  });
  await backend.invoke('close_watch', { onClose });
  return (held) => void backend.invoke('close_hold', { held });
}
