import { inDesktopApp, inPlugin } from '../midi/ports';

const REVOKE_AFTER_MS = 60_000;

/** Hands a file to the browser to save. The browser never says whether it did. */
export function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // Some webviews read the file only after click() has returned.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/** Saves a file and says so. The desktop app and the plugin name the full path, and only once the file is on disk. */
export async function saveFile(bytes: Uint8Array, name: string): Promise<string> {
  if (inPlugin()) {
    const { saveInPlugin } = await import('../midi/plugin');
    const path = await saveInPlugin(bytes, name);
    return path ? `Saved: ${path}` : 'Not saved: canceled';
  }
  if (!inDesktopApp()) {
    download(bytes, name);
    return `Sent to your downloads: ${name}`;
  }
  const { tauriBackend } = await import('../midi/tauri');
  return `Saved: ${await tauriBackend.invoke<string>('save_file', { name, bytes })}`;
}
