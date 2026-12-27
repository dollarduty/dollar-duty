// Signing out of the desktop: what waits is sent to Dropbox first, and only once nothing is left (or the person chooses
// to discard it) does the app leave Dropbox and forget everything it kept in this browser. Plain functions, so the
// order is tested without a screen (test/desktop/sign-out.test.ts).
import type { Budgets } from '../../engine/budget/session';
import type { Account } from '../../engine/prefs/device';
import { discardWarning, unsyncedWords } from '../../engine/words/receipt';

/** Why signing out would lose something: the sync's failure and what would be discarded. */
export type Stuck = { why: string; warning: string };

/** Sends every budget's waiting changes. Null when nothing is left waiting (or nothing was), so signing out loses nothing. */
export async function syncBeforeSignOut(budgets: Budgets): Promise<Stuck | null> {
  if (!discardWarning(budgets.opened().view())) return null;
  const left = await budgets.syncAll();
  const warning = discardWarning(budgets.opened().view());
  if (!left && !warning) return null;
  return { why: unsyncedWords(left) ?? "Couldn't sync.", warning: warning ?? '' };
}

/**
 * Leaves Dropbox and forgets this browser's copy. The token goes first, so nothing signs in again; then every sync is
 * stopped and what it held dropped, so none writes back after; then the stores themselves are emptied.
 */
export async function leave(budgets: Budgets, account: Account): Promise<void> {
  account.signOut();
  budgets.forget();
  await account.forgetBrowser();
}
