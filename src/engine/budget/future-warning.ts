// Money taken from the future: the first month after this one whose Ready to Assign / Available to Budget is below zero.
// Adapted from Toolkit for YNAB's Stealing From Future Warning (MIT, Copyright (c) 2016 Kevin Brown,
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/stealing-from-future/index.js): a red warning by Ready to
// Assign when a future month is negative. Dollar Duty also names the month and takes the person there, on both views.
import type { Currency } from '../core/currency';
import type { Rules } from '../core/math';
import { toBudgetWord } from './money-words';
import type { Month } from './rows';

/**
 * The first future month whose figure is below zero because money was budgeted ahead into it, or null. It warns only
 * while this month's own figure is zero or more (a negative one is already red where it stands), and only when some month
 * after this one, up to the negative one, has money budgeted: this month's overspending carried into the next is not
 * money taken from the future. It reads the engine's own per-month figures, adds nothing up and changes no number.
 * `months` is oldest first, as the view has it.
 */
export function negativeFutureMonth<M extends Pick<Month, 'month' | 'availableToBudget' | 'budgeted'>>(
  months: readonly M[],
  thisMonth: string,
  currency: Pick<Currency, 'sign'>,
): M | null {
  const current = months.find((m) => m.month === thisMonth);
  if (!current || currency.sign(current.availableToBudget) < 0) return null;
  let budgetedAhead = false;
  for (const m of months) {
    if (m.month <= thisMonth) continue;
    if (currency.sign(m.budgeted) > 0) budgetedAhead = true;
    if (currency.sign(m.availableToBudget) < 0) return budgetedAhead ? m : null;
  }
  return null;
}

/** What the warning says, the same on phone and desktop: "Overbudgeted in January 2027" (YNAB 4) or "Ready to Assign in January 2027" (new YNAB). */
export function futureWarningWords(rules: Rules | undefined, namedMonth: string): string {
  return `${toBudgetWord(rules, true)} in ${namedMonth}`;
}
