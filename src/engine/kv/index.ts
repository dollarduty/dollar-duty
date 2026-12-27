// A key-value port: the origin's localStorage in the browser, a Map in tests and the demo. Budget and settings both keep their JSON through it.

/** A key-value port: the origin's localStorage in the browser, anything with these three methods in a test. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A key-value port kept in memory: what a tab holds only until it reloads (the demo). */
export function memoryKeyValue(initial: Record<string, string> = {}): KeyValue {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  };
}

/** `storage` with every key kept under `prefix`: a key `k` is stored as `prefix + k`, so one app's keys stay apart from another's. */
export function scopedKeyValue(storage: KeyValue, prefix: string): KeyValue {
  return {
    getItem: (k) => storage.getItem(prefix + k),
    setItem: (k, v) => storage.setItem(prefix + k, v),
    removeItem: (k) => storage.removeItem(prefix + k),
  };
}

/** The JSON kept at `key` in `storage`; `fallback` when there is none or it cannot be read. */
export function readJSON<T>(storage: KeyValue, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
