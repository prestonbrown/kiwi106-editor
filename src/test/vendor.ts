import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REF = fileURLToPath(new URL('../../ref/', import.meta.url));

/**
 * Kiwitechnics' factory files are not redistributed with this repo; `scripts/fetch-ref.sh` downloads them
 * into ref/. A missing file fails the run.
 */
export function refFile(name: string): Uint8Array {
  const path = REF + name;
  if (!existsSync(path)) throw new Error(`Missing ${path}: run scripts/fetch-ref.sh`);
  return new Uint8Array(readFileSync(path));
}
