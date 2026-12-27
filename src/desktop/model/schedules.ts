// The Schedules page's editor (Actual's ScheduleDetails) on desktop's scheduled transactions: the same fields as the
// new-transaction row (model/register.ts's NewRow) and how often it comes. What it sends is what the phone's entry
// sheet sends for a schedule: { addSchedule } or { editSchedule, set }, the transaction's fields without cleared.
import type { Change } from '../../engine/budget/changes';
import type { Currency, Frequency, Scheduled } from '../../engine/budget/model';
import { amountText, saveSchedule } from '../../engine/edit';
import { addChange, blankRow, type NewRow, type RegisterLists } from './register';

/** A schedule's fields as the editor starts with them. */
export function rowOf(s: Scheduled, currency: Currency): NewRow {
  const amount = amountText(Math.abs(s.amount), currency);
  return {
    ...blankRow(s.accountId, s.date),
    payee: s.transferAccountId
      ? { transferTo: s.transferAccountId }
      : s.payee
        ? { payee: { id: s.payeeId, name: s.payee } }
        : null,
    memo: s.memo ?? '',
    categoryId: s.split ? null : s.categoryId,
    outflow: s.amount < 0 ? amount : '',
    inflow: s.amount > 0 ? amount : '',
    lines: s.lines
      ? s.lines.map(({ id, categoryId, amount, memo, transferAccountId }) => ({
          id,
          categoryId,
          amount,
          memo,
          transferAccountId: transferAccountId ?? null,
        }))
      : null,
  };
}

/**
 * The change the editor saves, or null while it can't (rowProblem says why). `uncategorized` as for a new transaction:
 * the budget needs a category and none is picked, which the editor asks about first.
 */
export function scheduleChange(
  row: NewRow,
  frequency: Frequency,
  lists: RegisterLists,
  existing?: Scheduled,
): { change: Change; uncategorized: boolean } | null {
  const made = addChange(row, lists);
  if (!made || !('add' in made.change)) return null;
  return { change: saveSchedule(made.change.add, frequency, existing), uncategorized: made.uncategorized };
}
