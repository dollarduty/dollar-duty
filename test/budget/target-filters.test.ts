// New YNAB's target filters, Underfunded, Overfunded and Snoozed: a category is in one by its target's state that month,
// and a category with no target is in none of them. Desktop offers them only to a budget that has targets, so a budget
// without any (every YNAB 4 budget) keeps the chips it had.
import { describe, expect, it } from 'vitest';
import { FILTERS, passesFilter } from '../../src/engine/budget/plan/filters';
import { currencyOf } from '../../src/engine/core/currency';
import type { TargetProgress } from '../../src/engine/core/targets';
import { desktopFilters, shownFilter } from '../../src/desktop/budget/BudgetFilter';

const usd = currencyOf('en_US', 'USD', 'en_US');
const progress = (state: TargetProgress['state']): TargetProgress => ({
  need: 10,
  asks: 10,
  over: 0,
  underfunded: state === 'underfunded' ? 5 : 0,
  funded: 5,
  left: 5,
  percent: 50,
  state,
  due: 'month',
  day: 30,
});

describe('the target filters', () => {
  it('are named as nYNAB names them', () => {
    expect(FILTERS.filter((f) => ['underfunded', 'overfunded', 'snoozed'].includes(f.id)).map((f) => f.label)).toEqual([
      'Underfunded',
      'Overfunded',
      'Snoozed',
    ]);
  });

  for (const state of ['underfunded', 'overfunded', 'snoozed'] as const)
    it(`list a category whose target is ${state}, and no other`, () => {
      expect(passesFilter(state, [0, 0, 0], usd, progress(state))).toBe(true);
      expect(passesFilter(state, [0, 0, 0], usd, progress('funded'))).toBe(false);
      expect(passesFilter(state, [0, 0, 0], usd)).toBe(false);
    });

  it('are offered on desktop only to a budget with targets', () => {
    expect(desktopFilters(false)).toEqual(['all', 'overspent', 'available']);
    expect(desktopFilters(true)).toEqual(['all', 'overspent', 'underfunded', 'overfunded', 'available', 'snoozed']);
    expect(shownFilter('underfunded', false)).toBe('all');
    expect(shownFilter('underfunded', true)).toBe('underfunded');
  });
});
