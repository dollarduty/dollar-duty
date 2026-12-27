// What the screens say for each receipt the budget reports (src/engine/budget/session/types.ts Receipt), and the Undo or Redo
// it offers. Shared by the phone's toast and the desktop's notifications, so both say the same thing.
import type { BudgetView, Budgets, Receipt } from '../budget/session';
import { problemWords } from './problem';

/** The words for each thing a change can do. The budget says which; these are what the person reads. */
export const DONE: Record<Extract<Receipt, { kind: 'recorded' }>['done'], string> = {
  'transaction-saved': 'Transaction saved',
  'transaction-deleted': 'Transaction deleted',
  'changes-saved': 'Changes saved',
  'marked-cleared': 'Marked cleared',
  'marked-uncleared': 'Marked uncleared',
  'transaction-approved': 'Transaction approved',
  'transactions-approved': 'Transactions approved',
  'transactions-categorized': 'Category changed',
  'flag-changed': 'Flag changed',
  'moved-to-scheduler': 'Moved to scheduled transactions',
  'schedule-after-sync': 'Move it to scheduled transactions once it has synced',
  'moved-to-account': 'Moved to another account',
  'transfer-into-account': 'Nothing moved: a transfer can’t go to the account it comes from',
  'reconciled-one-at-a-time': 'Nothing moved: move reconciled transactions one at a time',
  'budgeted-changed': 'Budgeted amount changed',
  'money-moved': 'Money moved',
  'note-saved': 'Note saved',
  'note-removed': 'Note removed',
  'account-added': 'Account added',
  'account-name-taken': 'Another account already has that name',
  'account-saved': 'Account saved',
  'account-hidden': 'Account hidden',
  'account-shown': 'Account shown',
  'account-deleted': 'Account deleted',
  'account-in-use': 'Only an account with no transactions can be deleted',
  'account-moved': 'Account moved',
  'reorder-on-desktop': 'Reorder this in YNAB4 on your computer, which can make room',
  'category-added': 'Category added',
  'category-saved': 'Category renamed',
  'category-hidden': 'Category hidden',
  'category-shown': 'Category shown',
  'category-deleted': 'Category deleted',
  'category-moved': 'Category moved',
  'group-added': 'Group added',
  'group-saved': 'Group renamed',
  'group-hidden': 'Group hidden',
  'group-deleted': 'Group deleted',
  'group-moved': 'Group moved',
  'category-name-taken': 'Another category there already has that name',
  'category-name-invalid': 'That name can’t be used for a category',
  'category-on-desktop': 'Change this category in YNAB4 on your computer',
  'payee-saved': 'Payee renamed',
  'payee-combined': 'Payees combined',
  'payee-hidden': 'Payee hidden',
  'payee-shown': 'Payee shown',
  'payee-name-invalid': 'That name can’t be used for a payee',
  'payee-on-desktop': 'Combine this payee in YNAB4 on your computer',
  'payee-rule-saved': 'Rename rule saved',
  'payee-rule-removed': 'Rename rule removed',
  'payee-rule-invalid': 'A rule needs text to match',
  'payees-renamed': 'Transactions renamed',
  'payees-none-to-rename': 'No transactions match these rules',
  'payee-category-saved': 'Payee category saved',
  'account-reconciled': 'Account reconciled',
  'reconcile-undone': 'Reconciling undone',
  'reconcile-unbalanced': 'The account and the statement aren’t balanced',
  'balance-adjusted': 'Balance adjusted',
  'split-on-desktop': 'Move splits with a transfer in YNAB4 on your computer',
  'split-line-side': 'Change this in its split: it’s one line of a split in another account',
  'match-on-desktop': 'Unmatch this in YNAB4 on your computer: it has a split or a transfer',
  'debt-on-desktop':
    'Add this account in YNAB4 on your computer: its Pre-YNAB Debt category needs room this budget doesn\u2019t have',
  'transactions-imported': 'Transactions imported',
  'nothing-imported': 'Nothing new to import',
  unmatched: 'Transactions unmatched',
  matched: 'Transactions matched',
  'memo-changed': 'Memo changed',
  'transactions-duplicated': 'Transactions duplicated',
  'overspending-changed': 'Overspending handling changed',
  'formats-changed': 'Budget properties changed',
  'budget-filled': 'Budget cells filled',
  'nothing-to-fill': 'No budget cells to fill',
  'schedule-added': 'Scheduled transaction added',
  'schedule-saved': 'Scheduled transaction saved',
  'schedule-deleted': 'Scheduled transaction deleted',
  'schedule-entered': 'Entered in the register',
  'schedule-skipped': 'Payment skipped',
  'scheduled-entered-due': 'Due scheduled transactions entered',
  'schedule-on-desktop': 'Move scheduled splits with a transfer in YNAB4 on your computer',
};

/** What desktop says cannot be undone: deleting an account, a category or a master category, and combining payees. */
// Entering the due scheduled transactions is desktop's own doing as it opens a budget, never the person's to take back.
export const FINAL: ReadonlySet<string> = new Set([
  'account-deleted',
  'category-deleted',
  'group-deleted',
  'payee-combined',
  'payees-renamed',
  'scheduled-entered-due',
]);

/**
 * Arranging the list shows itself: the row is already where it was dropped or the name is already typed, so there is nothing to say, and nothing to take back.
 * An assigned amount shows itself too: the cell and Ready to Assign already hold the new number, and its Undo is in Recent Moves (phone), and Edit → Undo, its key and History (desktop).
 * Scheduled transactions entered on their day are what the person set up, so they go in without a word.
 */
export const QUIET: ReadonlySet<string> = new Set([
  'category-moved',
  'group-moved',
  'category-saved',
  'group-saved',
  'budgeted-changed',
  'scheduled-entered-due',
]);

const changes = (n: number) => `${n} change${n === 1 ? '' : 's'}`;

/** What the sync line says while changes set aside wait on this device: "1 change not sent". */
export const notSentWords = (n: number): string => `${changes(n)} not sent`;

type Waiting = Pick<BudgetView, 'name' | 'waiting' | 'waitingElsewhere'>;

/**
 * What waits to sync, in a phrase: "2 changes", or naming each budget ("2 changes in Home and 1 change in Other") when
 * a budget not open has something waiting too. Undefined when nothing waits.
 */
export function waitingWords({ name, waiting, waitingElsewhere }: Waiting): string | undefined {
  const all = [{ name, waiting }, ...waitingElsewhere].filter((b) => b.waiting);
  if (!all.length) return undefined;
  const parts = waitingElsewhere.length ? all.map((b) => `${changes(b.waiting)} in ${b.name}`) : [changes(waiting)];
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** What signing out would drop, in one sentence: "2 changes not synced yet will be discarded." Undefined when nothing waits. */
export function discardWarning(v: Waiting): string | undefined {
  const list = waitingWords(v);
  return list && `${list} not synced yet will be discarded.`;
}

/** What the screens say when syncing every budget leaves something waiting (the settings sheet asks before signing out); null when nothing is left. */
export function unsyncedWords(u: Awaited<ReturnType<Budgets['syncAll']>>): string | null {
  if (!u) return null;
  if (u.kind === 'offline') return "Couldn't sync: you're offline.";
  if (u.kind === 'failed') return `Couldn't sync: ${problemWords(u.problem)}`;
  return "Couldn't sync: a change can't be sent to the budget.";
}

/** What the toast says for a receipt. */
export function receiptWords(r: Receipt): string {
  switch (r.kind) {
    case 'recorded':
      return DONE[r.done];
    case 'undone':
      return 'Undone';
    case 'redone':
      return 'Redone';
    case 'refused':
      return `Can't ${r.verb}: changed since`;
    case 'desktop-changed':
      return r.count === 1
        ? `Couldn't ${r.verb}: changed on desktop`
        : `Couldn't ${r.verb} ${r.count} changes: changed on desktop`;
    case 'change-lost':
      return r.count === 1
        ? 'Changed on desktop at the same time; desktop’s version kept.'
        : `${r.count} changes were changed on desktop at the same time; desktop’s version kept.`;
    case 'change-reapplied':
      return r.count === 1
        ? 'Changed on desktop at the same time; your edit was sent again on top.'
        : `${r.count} edits were changed on desktop at the same time; they were sent again on top.`;
    case 'not-sent':
      return `Couldn't send "${r.label}": ${r.reason}. It stays on this phone.`;
  }
}

/** The button a receipt offers, which takes its history entry to undo or redo it; none when there is nothing to take back. */
export function offerOf(r: Receipt): { label: 'Undo' | 'Redo'; entry: string } | null {
  switch (r.kind) {
    case 'recorded':
      return r.entry && !FINAL.has(r.done) ? { label: 'Undo', entry: r.entry } : null;
    case 'undone':
      return { label: 'Redo', entry: r.entry };
    case 'redone':
      return { label: 'Undo', entry: r.entry };
    case 'refused':
    case 'desktop-changed':
    case 'change-lost':
    case 'change-reapplied':
    case 'not-sent':
      return null;
  }
}

/** What a recorded change did not do: the budget declined it and said why. */
const DECLINED: ReadonlySet<Extract<Receipt, { kind: 'recorded' }>['done']> = new Set([
  'account-name-taken',
  'account-in-use',
  'reorder-on-desktop',
  'category-name-taken',
  'category-name-invalid',
  'category-on-desktop',
  'payee-name-invalid',
  'payee-on-desktop',
  'payee-rule-invalid',
  'payees-none-to-rename',
  'reconcile-unbalanced',
  'split-on-desktop',
  'split-line-side',
  'match-on-desktop',
  'debt-on-desktop',
  'nothing-imported',
  'schedule-after-sync',
  'transfer-into-account',
  'reconciled-one-at-a-time',
  'nothing-to-fill',
  'schedule-on-desktop',
]);

/**
 * How a receipt reads, for a screen that colours it (Actual's notifications): done; declined or left to desktop; or a
 * change of this device's that desktop's beat or that could not be sent.
 */
export function receiptTone(r: Receipt): 'positive' | 'warning' | 'error' {
  if (r.kind === 'recorded') return DECLINED.has(r.done) ? 'warning' : 'positive';
  if (r.kind === 'undone' || r.kind === 'redone') return 'positive';
  if (r.kind === 'refused' || r.kind === 'change-reapplied') return 'warning';
  return 'error';
}

/**
 * What desktop also leaves unsaid: a mark that changes in place under the pointer (the cleared C, the flag, the approve
 * dot, a category's note). YNAB 4 says nothing for these, and a toast would sit over the next rows being clicked down
 * the register; Undo stays on its key and in History. The phone keeps their toast: its Undo is the only way back there.
 */
export const SHOWN_IN_PLACE: ReadonlySet<string> = new Set([
  'marked-cleared',
  'marked-uncleared',
  'flag-changed',
  'transaction-approved',
  'transactions-approved',
  'note-saved',
  'note-removed',
]);

/** Whether desktop says nothing for a receipt: arranging the list, and a mark that shows itself in place. */
export const quiet = (r: Receipt) => r.kind === 'recorded' && (QUIET.has(r.done) || SHOWN_IN_PLACE.has(r.done));

/** The question before moving a reconciled transaction, on the phone and on desktop. */
export const RECONCILED_MOVE =
  'This transaction is reconciled. If you move it, this account will no longer match the bank balance you reconciled to. Move it anyway?';
