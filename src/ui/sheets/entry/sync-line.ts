// What the quiet line under the month says (sync-status.tsx). Its words are the desktop chip's (desktop/model/sync-note.ts):
// "Synced 12 min ago", "Syncing…", "Offline · 3 waiting".
import type { Problem } from '../../../engine/budget/session';
import { notSentWords } from '../../../engine/words/receipt';
import { agoLabel } from '../../../engine/words/since';

/** Problems that need nothing from the person: the changes are saved on this phone and the next sync sends them. */
const QUIET = new Set<Problem['kind']>(['offline', 'transport', 'still-waiting', 'other-tab']);

export const isQuiet = (p: Problem | null): boolean => Boolean(p && QUIET.has(p.kind));

/**
 * Numbers this old may be wrong: YNAB 4 or another phone could have spent since. Past it the line says how old they are,
 * so nobody buys against them unawares. A return to the app syncs at once (engine/budget/session/pull.ts), so online the line
 * shows "Syncing…" for a moment and goes; offline, or when Dropbox can't be reached, it stays.
 */
export const STALE_MS = 5 * 60_000;

export interface SyncLineInput {
  problem: Problem | null;
  waiting: number;
  /** Of those, how many the last sync set aside (BudgetView.notSent); absent counts none. */
  notSent?: number;
  syncing: boolean;
  /** When a sync last finished; null before the first, which the first read's own screen covers. */
  lastSync: number | null;
  now: number;
}

/** The line and whether it is there because the numbers are old; null for none. */
export function syncLine(s: SyncLineInput): { line: string; stale: boolean } | null {
  const p = s.problem;
  if (p && !isQuiet(p)) return null;
  const stale = s.lastSync !== null && s.now - s.lastSync >= STALE_MS;
  const ago = s.lastSync !== null ? agoLabel(s.lastSync, s.now) : '';
  if (p?.kind === 'other-tab') return { line: 'Syncing in another tab', stale: false };
  if (!p) {
    if (s.syncing) return stale ? { line: 'Syncing…', stale } : null;
    // The last sync set changes aside: they stay on this phone until the person deals with them.
    const n = s.notSent ?? 0;
    if (n > 0) return { line: notSentWords(n), stale: false };
    if (!stale) return null;
    return { line: `Synced ${ago}`, stale };
  }
  // Short enough to sit between the bar's buttons at 320pt. Old numbers matter more than the count waiting, and more
  // than why: the cloud with a line through it says the sync isn't getting through.
  const line = stale ? `Synced ${ago}` : null;
  const tail = s.waiting ? ` · ${s.waiting} waiting` : '';
  if (p.kind === 'still-waiting') return { line: line ?? `${s.waiting} waiting to upload`, stale };
  if (p.kind === 'offline') return { line: line ?? `Offline${tail}`, stale };
  return { line: line ?? `Not synced${tail}`, stale };
}
