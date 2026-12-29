// The desktop Budget page's Uncategorized row. After an nYNAB import, ₹2,250 of uncategorised money (savings interest
// among it) was in the header's Available but in no row, so the rows didn't add up to the header. The page now lists
// the row whenever a month shown has uncategorised activity or money, as the phone does (budget-view.ts).
import { describe, expect, test } from 'vitest';
import { type CategoryGroup, type Month, UNCATEGORIZED } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { cellOf, groupTotals } from '../../src/engine/budget/totals';
import { showsUncategorized } from '../../src/desktop/model/budget-grid';

const inr = currencyOf('hi_IN', null, 'en_IN');

const month = (m: string, categories: Month['categories'], remaining = 0): Month => ({
  month: m,
  notBudgetedLastMonth: 0,
  overspentLastMonth: 0,
  income: 0,
  budgeted: 0,
  outflows: 0,
  remaining,
  availableToBudget: 0,
  categories,
  note: '',
  notes: {},
  waiting: [],
  hasData: false,
  scheduled: {},
  upcoming: {},
});

const groups: CategoryGroup[] = [
  {
    id: 'g',
    name: 'Needs',
    categories: [{ id: 'groceries', name: 'Groceries', group: 'Needs', income: false }],
  } as CategoryGroup,
];

describe('the Uncategorized row on the desktop Budget page', () => {
  // November after the import: Groceries holds ₹13,691, Uncategorized ₹2,250 with no activity, the header ₹15,941.
  const nov = month('2026-11', { groceries: [9000, -5880, 13691], [UNCATEGORIZED]: [0, 0, 2250] }, 15941);

  test('is listed while a month shown carries uncategorised money, even with no activity that month', () => {
    expect(showsUncategorized([nov], inr)).toBe(true);
  });

  test('so the rows listed add up to the header’s Available', () => {
    const listed =
      groups.reduce(
        (n, g) =>
          n +
          groupTotals(
            nov,
            g.categories.map((c) => c.id),
            inr,
          ).available,
        0,
      ) + (showsUncategorized([nov], inr) ? cellOf(nov, UNCATEGORIZED)[2] : 0);
    expect(listed).toBe(nov.remaining);
  });

  test('is listed for uncategorised spending that leaves nothing behind', () => {
    expect(showsUncategorized([month('2026-11', { [UNCATEGORIZED]: [0, -40, 0] })], inr)).toBe(true);
  });

  test('is never an empty row', () => {
    expect(showsUncategorized([month('2026-11', {})], inr)).toBe(false);
    expect(showsUncategorized([month('2026-11', { [UNCATEGORIZED]: [0, 0, 0.001] })], inr)).toBe(false);
  });

  test('is listed when any one of the months shown needs it', () => {
    expect(showsUncategorized([month('2026-10', {}), nov], inr)).toBe(true);
  });
});
