// The real Backend for native.ts. Imported only inside the desktop app.

import { Channel, invoke } from '@tauri-apps/api/core';
import type { Backend } from './native';

export const tauriBackend: Backend = {
  invoke,
  channel: (receive) => new Channel(receive),
};
