// The budget inspector's two Toolkit for YNAB totals, read from the engine's figures alone (view.ts's Month):
// Show Total Overspent (MIT, Copyright (c) 2016 Kevin Brown; adapted from
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/display-total-overspent/index.js) and Show Upcoming
// Transaction Total (MIT, same copyright; adapted from
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/display-upcoming-amount/index.js). Both are read-only.
import { type Currency, type Month, roundAmount } from '../../engine/budget/model';
import { cellOf } from './budget-grid';

/**
 * What the categories are overspent, added up: each category's Available below zero, never its money left, rounded to
 * the currency's decimals as the engine's own totals are. Zero when none is overspent.
 */
export function overspentTotal(month: Month, ids: Iterable<string>, currency: Pick<Currency, 'digits'>): number {
  let total = 0;
  for (const id of ids) total += Math.min(cellOf(month, id)[2], 0);
  return roundAmount(total, currency.digits);
}

/**
 * What the categories' scheduled transactions will do this month, signed as Activity (inflows positive, outflows
 * negative), from the engine's Month.upcoming (scheduledNet). Zero when there are none.
 */
export function upcomingTotal(month: Month, ids: Iterable<string>, currency: Pick<Currency, 'digits'>): number {
  let total = 0;
  for (const id of ids) total += month.upcoming[id] ?? 0;
  return roundAmount(total, currency.digits);
}
