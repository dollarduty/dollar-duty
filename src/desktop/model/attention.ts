// What needs the person, counted on the control that deals with it (Overleaf's count on its Recompile button): the
// overspent categories on the budget's Overspent chip and the Budget page's link, and on a register the transactions
// to approve or to give a category, each a button that finds them with desktop's own search terms. Every count is
// worked out from the engine's figures by the same test that lists the rows, so a count never disagrees with its list.
import type { Currency, Month, Transaction } from '../../engine/budget/model';
import { cellOf } from '../../engine/budget/totals';

/** Desktop's register search for the transactions to approve: entered by the scheduler or an import, not yet approved. */
export const TO_APPROVE = 'Is:Unapproved';
/** Desktop's register search for the transactions the budget needs a category for. */
export const NEEDS_CATEGORY = 'Is:NeedsCategory';

/** The categories of `ids` overspent (Available below zero, as the currency rounds it) in any of `months` (the budget passes the selected month alone): what the Overspent filter lists. */
export function overspentCount(months: Month[], ids: Iterable<string>, currency: Pick<Currency, 'sign'>): number {
  let n = 0;
  for (const id of ids) if (months.some((m) => currency.sign(cellOf(m, id)[2]) < 0)) n++;
  return n;
}

/** How many of `rows` (a search's) belong to each account, by account id. */
export function countByAccount(rows: Pick<Transaction, 'id' | 'accountId'>[]): Map<string, number> {
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    counts.set(r.accountId, (counts.get(r.accountId) ?? 0) + 1);
  }
  return counts;
}

/** The transactions an account's register asks the person about: to approve or to categorize, each counted once. */
export function attentionByAccount(
  toApprove: Pick<Transaction, 'id' | 'accountId'>[],
  needsCategory: Pick<Transaction, 'id' | 'accountId'>[],
): Map<string, number> {
  return countByAccount([...toApprove, ...needsCategory]);
}

/** A count's words: "1 to approve", "3 need a category". */
export function attentionLabel(kind: 'approve' | 'category', n: number): string {
  return kind === 'approve' ? `${n} to approve` : `${n} ${n === 1 ? 'needs' : 'need'} a category`;
}
