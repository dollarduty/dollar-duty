// The budgets opened on this device lately, kept in this browser for the title bar's quick switch. Per-device UI
// state only: never written into a budget or its sidecar files. A browser that refuses storage simply has no recents.
import type { Choice } from '../../engine/budget/session';

/** The localStorage key: the desktop's own, like its other view choices. */
export const RECENTS_KEY = 'dd.desktop.recentBudgets';
/** How many opened budgets the store keeps. */
export const RECENTS_MAX = 10;
/** How many other recent budgets the menu offers at the top. */
export const QUICK_SWITCH_MAX = 3;

export interface RecentBudget {
  path: string;
  name: string;
}

/** A recent budget as the quick switch shows it: its folder is given only when another shown recent has the same name. */
export interface RecentSwitch extends RecentBudget {
  folder?: string;
}

const parentOf = (path: string): string => {
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? '/' : path.slice(0, cut);
};
export { parentOf as parentFolder };

/** A budget's folder path as the same words the title bar's label uses: "YNAB", "Clients / 2026", or "Dropbox". */
export function folderWords(path: string): string {
  const folders = path.split('/').filter(Boolean).slice(0, -1);
  return folders.length ? folders.join(' / ') : 'Dropbox';
}

/** The recents kept as text, in order, without duplicates or malformed entries. */
export function parseRecents(raw: string | null): RecentBudget[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const out: RecentBudget[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const { path, name } = item as { path?: unknown; name?: unknown };
      if (typeof path !== 'string' || !path || typeof name !== 'string' || out.some((r) => r.path === path)) continue;
      out.push({ path, name });
      if (out.length === RECENTS_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** The recents kept on this device, most recent first. */
export function storedRecents(): RecentBudget[] {
  try {
    return parseRecents(localStorage.getItem(RECENTS_KEY));
  } catch {
    return [];
  }
}

/** The folder listings already read in this tab: a recent missing from one it covers is no longer in Dropbox. */
let ynabListing: Set<string> | null = null;
const folderListings = new Map<string, Set<string>>();

/** Whether the YNAB-folder listing (findBudgets without a path) covers `path`: budgets in /YNAB and one folder inside it. */
function coveredByYnabListing(path: string): boolean {
  const parts = path.split('/').filter(Boolean);
  return parts[0] === 'YNAB' && parts.length >= 2 && parts.length <= 3 && /\.ynab4$/i.test(parts[parts.length - 1]);
}

/** Notes a budget listing already loaded from Dropbox, so quick switch can leave out recents it shows are gone. */
export function noteBudgetListing(path: string | undefined, choices: readonly Choice[]): void {
  const budgets = choices.filter((c) => c.kind === 'budget').map((c) => c.path);
  if (path === undefined) {
    ynabListing = new Set(budgets);
    folderListings.set('/YNAB', new Set(budgets.filter((p) => parentOf(p) === '/YNAB')));
  } else {
    folderListings.set(path, new Set(budgets.filter((p) => parentOf(p) === path)));
  }
}

/** Whether a loaded listing says `path` is there, gone, or nothing is known about it yet. */
export function listedRecent(path: string): 'present' | 'missing' | 'unknown' {
  const folder = folderListings.get(parentOf(path));
  if (folder) return folder.has(path) ? 'present' : 'missing';
  if (ynabListing && coveredByYnabListing(path)) return ynabListing.has(path) ? 'present' : 'missing';
  return 'unknown';
}

function noteListed(path: string): void {
  if (ynabListing && coveredByYnabListing(path)) ynabListing.add(path);
  folderListings.get(parentOf(path))?.add(path);
}

/** Records that the budget at `path`, named `name`, just opened: first, deduped by path, capped at RECENTS_MAX. */
export function recordRecent(path: string, name: string): void {
  if (!path || !name) return;
  const next = [{ path, name }, ...storedRecents().filter((r) => r.path !== path)].slice(0, RECENTS_MAX);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Storage is blocked: quick switch has no recents this visit.
  }
  noteListed(path);
}

/** Drops a budget from the recents (renamed or deleted) and from the loaded listings. */
export function forgetRecent(path: string): void {
  const next = storedRecents().filter((r) => r.path !== path);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Storage is blocked: there was nothing kept to drop.
  }
  if (ynabListing) ynabListing.delete(path);
  folderListings.get(parentOf(path))?.delete(path);
}

const listedMissing = (path: string) => listedRecent(path) === 'missing';

/**
 * The up-to-three other recent budgets for the quick switch, most recent first, leaving out the open one and any whose
 * loaded listing says it is gone. When two shown recents share a name, each gets its folder so they can be told apart.
 */
export function quickRecents(
  recents: readonly RecentBudget[],
  current: string,
  isMissing: (path: string) => boolean = listedMissing,
): RecentSwitch[] {
  const shown = recents.filter((r) => r.path !== current && !isMissing(r.path)).slice(0, QUICK_SWITCH_MAX);
  const names = new Map<string, number>();
  for (const r of shown) names.set(r.name, (names.get(r.name) ?? 0) + 1);
  return shown.map((r) => {
    const folder = (names.get(r.name) ?? 0) > 1 ? folderWords(r.path) : undefined;
    return folder ? { path: r.path, name: r.name, folder } : { path: r.path, name: r.name };
  });
}
