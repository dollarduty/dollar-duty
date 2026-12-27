// The import tour kept in this browser, per budget (by its path): what the import found, and whether it has been seen.
// A convenience only: the budget never depends on it, and a browser that refuses storage just shows the tour once,
// right after the import, and can't show it again.
import type { ImportTour } from '../../engine/words/import-tour';

const KEY = 'dd.desktop.importTour:';

export interface KeptTour extends ImportTour {
  seen: boolean;
}

/** Keeps `tour` for the budget at `path`, to be shown when it opens. */
export function keepTour(path: string, tour: ImportTour): void {
  try {
    localStorage.setItem(KEY + path, JSON.stringify({ ...tour, seen: false } satisfies KeptTour));
  } catch {
    // Storage is blocked: there is no tour to show.
  }
}

/** The tour kept for the budget at `path`, if any. */
export function keptTour(path: string): KeptTour | null {
  try {
    const raw = localStorage.getItem(KEY + path);
    if (!raw) return null;
    const t = JSON.parse(raw) as Partial<KeptTour>;
    return typeof t.accounts === 'number' && Array.isArray(t.walks)
      ? { ...(t.app === 'Actual' && { app: t.app }), accounts: t.accounts, walks: t.walks, seen: !!t.seen }
      : null;
  } catch {
    return null;
  }
}

/** Marks the tour seen (or not, to show it again). */
export function markTour(path: string, seen: boolean): void {
  const t = keptTour(path);
  if (!t) return;
  try {
    localStorage.setItem(KEY + path, JSON.stringify({ ...t, seen }));
  } catch {
    // Storage is blocked: the tour shows again next time.
  }
}
