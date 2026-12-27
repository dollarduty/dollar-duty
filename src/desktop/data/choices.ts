// A view's choice kept in this browser, per device and never in the budget: the sidebar's fold, the budget's compact
// rows. A browser that refuses storage (a private window, blocked site data) keeps the default for the visit.

/** The stored choice under `key`: true only if it was saved as on. */
export function recalled(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** The stored choice under `key`, or `fallback` when nothing has been saved there yet. */
export function recalledOr(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === '1';
  } catch {
    return fallback;
  }
}

/** Keeps the choice under `key`; a refusal is ignored, the choice then lasts the visit. */
export function remember(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '');
  } catch {
    // Storage is blocked: the choice still applies until the page is closed.
  }
}
