// The Budget screen's filters, the same on phone and desktop: which categories are in view, worked out from the three
// numbers desktop shows per category (budgeted, activity, available), so a filter never disagrees with desktop. Underfunded
// and Overfunded, new YNAB's, list what its chips list, which is what Auto-Assign's Underfunded and Reduce Overfunding act
// on (auto-assign.ts): a target short or over that month (core/targets.ts), an overspent category, and a card's payment
// category holding less, or more, than the card owes. Snoozed reads the target alone.
import type { Currency } from '../../core/currency';
import type { TargetProgress } from '../../core/targets';
import type { CategoryMonth } from '../model';

export type FilterId =
  | 'all'
  | 'overspent'
  | 'available'
  | 'budgeted'
  | 'activity'
  | 'underfunded'
  | 'overfunded'
  | 'snoozed';

export const FILTERS: { id: FilterId; label: string; detail: string }[] = [
  { id: 'all', label: 'All', detail: 'Every category' },
  { id: 'overspent', label: 'Overspent', detail: 'Available is below zero' },
  { id: 'available', label: 'Money Available', detail: 'Available is above zero' },
  { id: 'budgeted', label: 'Budgeted', detail: 'Something budgeted this month' },
  { id: 'activity', label: 'Has Activity', detail: 'Spent or received this month' },
  {
    id: 'underfunded',
    label: 'Underfunded',
    detail: 'Needs more this month: its target, overspending, scheduled bills, or what its card owes',
  },
  { id: 'overfunded', label: 'Overfunded', detail: 'Holds more than its target needs, or than its card owes' },
  { id: 'snoozed', label: 'Snoozed', detail: 'Its target is snoozed this month' },
];

/** The filters that read targets: offered only where the budget has targets. */
export const TARGET_FILTERS: readonly FilterId[] = ['underfunded', 'overfunded', 'snoozed'];

/**
 * Whether a category belongs in the list under a filter. `owed`: for a card's payment category on new YNAB's rules, what
 * the card owes (cardsOwe); absent for every other category. A card being paid off by a date is short, or over, only when its target is.
 * `bills`: what its scheduled bills are short of (Month.bills).
 */
export function passesFilter(
  filter: FilterId,
  [budgeted, activity, available]: CategoryMonth,
  currency: Pick<Currency, 'sign'>,
  target?: TargetProgress,
  owed?: number,
  bills = 0,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'overspent':
      return currency.sign(available) < 0;
    case 'available':
      return currency.sign(available) > 0;
    case 'budgeted':
      return currency.sign(budgeted) !== 0;
    case 'activity':
      return currency.sign(activity) !== 0;
    case 'underfunded':
      return (
        target?.state === 'underfunded' ||
        currency.sign(available) < 0 ||
        currency.sign(bills) > 0 ||
        (owed !== undefined && !target?.payoff && currency.sign(owed - available) > 0)
      );
    case 'overfunded':
      // A card's as Reduce Overfunding counts it: what it holds beyond what the card owes, never more than it was assigned;
      // one being paid off by a date by its target alone.
      return owed !== undefined && !target?.payoff
        ? currency.sign(Math.min(available - owed, budgeted)) > 0
        : target?.state === 'overfunded';
    case 'snoozed':
      return target?.state === 'snoozed';
  }
}
