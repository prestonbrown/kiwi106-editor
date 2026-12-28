// What the page keeps in the browser between visits.

/** The JSON saved under `key`; `fallback` when there is none, or it cannot be read. */
export function readSaved<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
