// What a month's categories add up to: a master category's totals, the picked categories', and Toolkit for YNAB's two,
// Show Total Overspent (MIT, Copyright (c) 2016 Kevin Brown; adapted from
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/display-total-overspent/index.js) and Show Upcoming
// Transaction Total (MIT, same copyright; adapted from
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/display-upcoming-amount/index.js). Every figure added
// is one the engine worked out (view.ts's Month). Reading only.
import { roundAmount } from '../../core/currency';
import type { CategoryMonth, Currency, Month } from '../model';
import { addUp } from './add-up';

export interface GroupTotals {
  budgeted: number;
  activity: number;
  available: number;
}

type Categories = Pick<Month, 'categories'>;
type Digits = Pick<Currency, 'digits'>;

const ZERO: CategoryMonth = [0, 0, 0];

/** A category's numbers in a month: zeros for a category the month doesn't list. */
export function cellOf(month: Categories, categoryId: string): CategoryMonth {
  return month.categories[categoryId] ?? ZERO;
}

/** What the categories add up to in a month, a master category's or any others: each figure's sum, rounded as the currency rounds. */
export function groupTotals(month: Categories, ids: readonly string[], currency: Digits): GroupTotals {
  const total = (i: 0 | 1 | 2) =>
    addUp(
      ids.map((id) => cellOf(month, id)[i]),
      currency.digits,
    );
  return { budgeted: total(0), activity: total(1), available: total(2) };
}

/** What the picked categories add up to, as a group's do, and what they were left with from last month. */
export function pickedTotals(month: Categories, picked: readonly string[], currency: Digits) {
  const t = groupTotals(month, picked, currency);
  return { ...t, start: roundAmount(t.available - t.budgeted - t.activity, currency.digits) };
}

/**
 * What the categories are overspent, added up: each category's Available below zero, never its money left. Zero when
 * none is overspent.
 */
export function overspentTotal(month: Categories, ids: readonly string[], currency: Digits): number {
  return addUp(
    ids.map((id) => Math.min(cellOf(month, id)[2], 0)),
    currency.digits,
  );
}

/**
 * What the categories' scheduled transactions will do this month, signed as Activity (inflows positive, outflows
 * negative), from the engine's Month.upcoming (scheduledNet). Zero when there are none.
 */
export function upcomingTotal(month: Pick<Month, 'upcoming'>, ids: readonly string[], currency: Digits): number {
  return addUp(
    ids.map((id) => month.upcoming[id] ?? 0),
    currency.digits,
  );
}
