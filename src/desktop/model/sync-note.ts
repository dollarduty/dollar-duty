// What the account chip at the sidebar's foot says about sync (AccountMenu.tsx): a muted line under the email, always
// there, and a dot on the avatar while something is wrong. Toasts say what went wrong (Notifications.tsx); this is
// what stays after they are closed. The words are the phone's (ui/tabs/budget/sync-status.tsx): "Offline · 3 waiting".
import type { Problem } from '../../engine/budget/session';
import { needsYou, problemShort } from '../../engine/words/problem';

/** The words for any failure, for desktop views that may not reach engine/words themselves. */
export { failureWords } from '../../engine/words/problem';
import { notSentWords } from '../../engine/words/receipt';
import { sinceLabel } from '../../engine/words/since';

/** Changes waiting this long to go up are named in a toast that stays until closed: they are not in Dropbox yet. */
export const STUCK_MS = 10 * 60 * 1000;

export interface SyncNoteInput {
  loaded: boolean;
  /** A sync runs, or the one the person asked for still turns (syncTurning). */
  syncing: boolean;
  /** The problem the last sync left, if any (problem-note.ts useProblem). */
  problem: Problem | null;
  /** Changes made here not yet in Dropbox. */
  waiting: number;
  /** Of those, how many the last sync set aside (BudgetView.notSent); absent counts none. */
  notSent?: number;
  /** When changes began to wait, unbroken since: null while none wait. */
  waitingSince: number | null;
  lastSync: number | null;
}

/** The avatar's dot: none while all is well, amber for what passes on its own, red for what needs the person. */
export type SyncTone = 'ok' | 'warning' | 'error';

/** `line` is the words under the email; `tone` the avatar's dot; `menu` what Sync now's row says of the last sync. */
export function syncNote(s: SyncNoteInput, now = Date.now()): { line: string; tone: SyncTone; menu: string } {
  const since = s.lastSync ? `Synced ${sinceLabel(s.lastSync, now).toLowerCase()}` : 'Not synced yet';
  const tail = s.waiting ? ` · ${s.waiting} waiting` : '';
  const stuck = s.waitingSince !== null && now - s.waitingSince >= STUCK_MS;
  const menu = s.syncing ? 'Syncing…' : since;
  if (s.problem) {
    const line =
      s.problem.kind === 'still-waiting' ? `${s.waiting} waiting to upload` : `${problemShort(s.problem)}${tail}`;
    return { line, tone: needsYou(s.problem) ? 'error' : 'warning', menu };
  }
  if (!s.loaded) return { line: 'Reading…', tone: 'ok', menu };
  if (s.syncing) return { line: 'Syncing…', tone: 'ok', menu };
  // Set aside by the last sync: they stay here until dealt with, so they show at once.
  if (s.notSent) return { line: notSentWords(s.notSent), tone: 'warning', menu };
  if (s.waiting) return { line: `${s.waiting} waiting`, tone: stuck ? 'warning' : 'ok', menu };
  return { line: since, tone: 'ok', menu };
}

/** The toast for changes that have waited STUCK_MS: they are saved here, but not in Dropbox yet. */
export const stuckWords = (waiting: number): string =>
  `${waiting} change${waiting === 1 ? '' : 's'} ${waiting === 1 ? 'hasn’t' : 'haven’t'} reached Dropbox yet. ${waiting === 1 ? 'It is' : 'They are'} saved on this computer, and go up with the next sync that gets through.`;

/** One turn of the sync icon (chrome.css .dd-sync-turning): a sync the person asked for says "Syncing…" this long at least. */
export const SYNC_TURN_MS = 1000;

/**
 * Whether the chip says a sync runs. The 'syncing' status covers only the upload, which with nothing to send ends before
 * a frame is drawn; so it also says so while the sync the person asked for runs (the rules and targets it reads after),
 * and is `held` for one whole turn from the ask, so a quick sync is still seen to happen.
 */
export function syncTurning(s: { syncing: boolean; askedRunning: boolean; held: boolean }): boolean {
  return s.syncing || s.askedRunning || s.held;
}

/**
 * What a screen reader hears of a sync, in the chip's hidden status line: only a sync the person asked for is spoken,
 * start and finish, so the syncs that run by themselves don't talk over their work; a sync that fails says nothing
 * here, as its toast speaks for it.
 */
export function syncHeard(s: { asked: boolean; syncing: boolean; problem: boolean }): string {
  if (!s.asked) return '';
  if (s.syncing) return 'Syncing';
  return s.problem ? '' : 'Synced';
}
