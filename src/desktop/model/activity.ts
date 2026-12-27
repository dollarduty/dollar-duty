// The order a category's Activity, opened in place (budget/ActivityPopover.tsx), lists its transactions in.
import type { Transaction } from '../../engine/budget/model';

/** The rows newest first, as the register lists them; on one day, in the register's order. */
export function newestFirst(rows: readonly Transaction[]): Transaction[] {
  return rows
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : a.i - b.i))
    .map(({ t }) => t);
}
