// The phone's own key-value storage on this browser: localStorage, with an in-memory store behind it for a browser
// that blocks site data. A SecurityError at startup would otherwise stop the app before its first render; instead the
// guarded store keeps what it can for this visit and the flag says localStorage was refused.
import type { KeyValue } from '../../engine/kv';

type Backing = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface PhoneStorage extends KeyValue {
  /** True once localStorage threw (site data blocked): reads and writes fall back to memory for this visit. */
  readonly blocked: boolean;
}

/** localStorage as a KeyValue that never throws: a throwing broker falls back to an in-memory Map and marks it blocked. */
export function createPhoneStorage(local: () => Backing | undefined = () => globalThis.localStorage): PhoneStorage {
  const memory = new Map<string, string>();
  let blocked = false;
  const backing = (): Backing | undefined => {
    if (blocked) return undefined;
    try {
      return local();
    } catch {
      blocked = true;
      return undefined;
    }
  };
  return {
    get blocked() {
      return blocked;
    },
    getItem(key) {
      const storage = backing();
      if (!storage) return memory.get(key) ?? null;
      try {
        return storage.getItem(key);
      } catch {
        blocked = true;
        return memory.get(key) ?? null;
      }
    },
    setItem(key, value) {
      const storage = backing();
      if (!storage) {
        memory.set(key, value);
        return;
      }
      try {
        storage.setItem(key, value);
      } catch {
        blocked = true;
        memory.set(key, value);
      }
    },
    removeItem(key) {
      const storage = backing();
      if (!storage) {
        memory.delete(key);
        return;
      }
      try {
        storage.removeItem(key);
      } catch {
        blocked = true;
        memory.delete(key);
      }
    },
  };
}
