// With several months side by side, the filter chips sit in the names' corner, shared by every month, and didn't say
// whose they were. They read the selected month only (BudgetPage's filterMonth): 2026-12-05, the Overspent count was
// of categories overspent in any month shown, so settled overspending in a past month counted as work, the number moved
// as the months scrolled, and it disagreed with the red cells of the selected month. With more than one month, the
// chip's tooltip and what a screen reader hears name the month.
import { describe, expect, test } from 'vitest';
import { filterCountLabel, filterTitle } from '../../src/desktop/budget/BudgetFilter';

describe('a filter chip says which month it reads', () => {
  test('with one month, only what it keeps', () => {
    expect(filterTitle('overspent')).toBe('Overspent: Available is below zero');
    expect(filterCountLabel('overspent', 1)).toBe('Overspent, 1 category');
  });
  test('with several, the selected month by name', () => {
    expect(filterTitle('overspent', 'November 2026')).toBe('Overspent: Available is below zero in November 2026');
    expect(filterTitle('available', 'November 2026')).toBe('Money Available: Available is above zero in November 2026');
    expect(filterCountLabel('overspent', 10, 'November 2026')).toBe('Overspent, 10 categories in November 2026');
  });
  test('All is every category, whatever the month', () => {
    expect(filterTitle('all', 'November 2026')).toBe('All: Every category');
  });
});
