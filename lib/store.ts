/* `localStorage` throws rather than returning null in a private window on
   some browsers, when site data is blocked and when the quota is full, and
   merely naming `window.localStorage` can throw. Every touch is guarded. */

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    const s = window.localStorage;
    s.getItem("probe");
    return s;
  } catch {
    return null;
  }
}

export function readRaw(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/* false is the caller's cue to say so */
export function writeRaw(storage: StorageLike | null, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function parseJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
