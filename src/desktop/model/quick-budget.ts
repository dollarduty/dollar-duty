// The month menu's Quick Budget fills and their confirmations, worded as the phone's Quick Budget sheet words them
// (src/ui/tabs/budget/quick-budget-sheet.tsx, after desktop's MonthColumnTitle). The averages are offered only with the
// months to work them out.
import { addMonths, type Currency, type Month, roundAmount } from '../../engine/budget/model';
import { fromMonths, historyMonths, monthFill, type QuickBudget } from '../../engine/budget/plan';
import { monthName } from './months';

export interface Fill {
  kind: QuickBudget;
  label: string;
  question: string;
}

/**
 * With `among` (how many categories are picked), each question asks about the picked ones alone, as the fill then
 * touches only those (the Quick Budget change's categoryIds).
 */
export function quickBudgetFills(
  months: Month[],
  month: string,
  today: string,
  currency: Pick<Currency, 'digits' | 'plain' | 'dates'>,
  among?: number,
): Fill[] {
  const history = historyMonths(fromMonths(months, currency.digits), month, today);
  const zero = currency.plain(0);
  const named = (m: string) => monthName(m, currency.dates);
  const avg = Math.min(3, history);
  const fills: (Fill | false)[] = [
    {
      kind: 'budgeted-last-month',
      label: 'Budget values used last month',
      question: `Fill in empty budget cells with the amounts budgeted in ${named(addMonths(month, -1))}?`,
    },
    {
      kind: 'outflows-last-month',
      label: 'Outflows last month',
      question: `Fill in empty budget cells with the outflows from ${named(addMonths(month, -1))}?`,
    },
    history > 1 && {
      kind: 'average',
      label: `Average outflows for the last ${avg} months`,
      question: `Fill in empty budget cells with average outflows for the last ${avg} months?`,
    },
    history > 3 && {
      kind: 'average-year',
      label: `Average outflows for the last year${history === 12 ? '' : ` (only ${history} months available)`}`,
      question: 'Fill in empty budget cells with average outflows for the last year?',
    },
    {
      kind: 'scheduled',
      label: 'Total scheduled outflows this month',
      question: `Fill in empty budget cells with the total scheduled outflows for ${named(month)}?`,
    },
    {
      kind: 'balance-to-zero',
      label: `Balance to ${zero}`,
      question: 'Fill in empty budget cells to bring the category balance to 0?',
    },
    {
      kind: 'zero',
      label: `Set every budget to ${zero}`,
      question: `Budget ${zero} for every category this month? This replaces every budgeted amount in ${named(month)}.`,
    },
  ];
  const shown = fills.filter((f): f is Fill => !!f);
  if (among === undefined) return shown;
  const these = among === 1 ? 'the category picked' : `the ${among} categories picked`;
  return shown.map((f) => ({
    ...f,
    label: f.kind === 'zero' ? `Set their budgets to ${zero}` : f.label,
    question:
      f.kind === 'zero'
        ? `Budget ${zero} for ${these}? This replaces their budgeted amounts in ${named(month)}.`
        : f.question
            .replace('Fill in empty budget cells', `Fill in the empty budget cells of ${these}`)
            .replace('the category balance', 'their balances'),
  }));
}

/**
 * What a fill would change: how many categories, and what it adds to their budgeted amounts (less, for zero), worked out
 * as the change itself works it out (engine/budget/plan/quick-budget.ts monthFill) over the categories the page lists.
 */
export function fillAdds(
  months: Month[],
  kind: QuickBudget,
  month: string,
  categoryIds: readonly string[],
  today: string,
  digits: number,
): { categories: number; adds: number } {
  const source = fromMonths(months, digits);
  const rows = monthFill(source, kind, month, [...categoryIds], today);
  const adds = rows.reduce((n, [id, after]) => n + after - (source.cell(month, id)?.budgeted ?? 0), 0);
  return { categories: rows.length, adds: roundAmount(adds, digits) };
}
