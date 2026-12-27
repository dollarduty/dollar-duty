// Asking the browser not to evict what this phone keeps. Safari can clear a site's script-written storage after a week
// without use (unless the app is on the Home Screen), and that would drop changes not yet uploaded. The budget says when
// there is work to keep (its `durable`); this only asks, and keeps what it was told.

/** Whether storage is kept: true granted, false refused, null not asked (or no support). */
let kept: boolean | null = null;
let asking: Promise<boolean | null> | null = null;

/** Whether the browser keeps this phone's storage, as far as this page has been told: null until it is asked. */
export function keptStorage(): boolean | null {
  return kept;
}

/** Asks the browser to keep the phone's storage, and resolves to whether it is kept. One ask at a time; never throws. */
export function requestPersistence(): Promise<boolean | null> {
  asking ??= ask().finally(() => {
    asking = null;
  });
  return asking;
}

async function ask(): Promise<boolean | null> {
  const storage = globalThis.navigator?.storage;
  if (!storage?.persist) return kept;
  try {
    kept = (await storage.persisted?.()) || (await storage.persist());
  } catch {
    // Keep whatever was known before.
  }
  return kept;
}
