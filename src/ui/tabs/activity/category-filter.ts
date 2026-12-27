// Activity's category filter, a presentation of the budget's transactions like search.ts: which rows show for the
// categories chosen, and the amount each shows.
import type { Transaction } from '../../../engine/budget/model';

/** The filter's entry for transfers, which carry no category. Never a category id: those are GUIDs or "Category/…". */
export const TRANSFERS = 'transfers';

/** Whether a line with category `categoryId` (null: none, as on a transfer) of a transfer or not is among `chosen`. */
const chosenLine = (chosen: ReadonlySet<string>, categoryId: string | null, transfer: boolean) =>
  categoryId ? chosen.has(categoryId) : transfer && chosen.has(TRANSFERS);

/**
 * The rows in the categories `chosen` (every row when none is chosen). A split shows when any of its lines is in a
 * chosen category, with only those lines' total as its amount; a transfer with no category shows for TRANSFERS.
 */
export function inCategories(rows: Transaction[], chosen: ReadonlySet<string>): Transaction[] {
  if (!chosen.size) return rows;
  return rows.flatMap((t) => {
    if (!t.lines) return chosenLine(chosen, t.categoryId, t.transferAccountId !== null) ? [t] : [];
    const lines = t.lines.filter((l) => chosenLine(chosen, l.categoryId, l.transfer));
    return lines.length ? [{ ...t, amount: lines.reduce((sum, l) => sum + l.amount, 0) }] : [];
  });
}
