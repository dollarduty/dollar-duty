// With several months shown, the inspector reads the one last clicked or tabbed into, and that month's card wears the
// accent cap (BudgetPage, MonthCard). Which month a cell is in comes from its place in its row (CategoryTable).
import { describe, expect, test } from 'vitest';
import { inspectedMonth, monthOfCell } from '../../src/desktop/model/budget-grid';

const shown = [{ month: '2026-10' }, { month: '2026-11' }, { month: '2026-12' }];

describe('the month the inspector reads', () => {
  test('the one chosen, while it is shown', () => {
    expect(inspectedMonth(shown, '2026-12', '2026-11')?.month).toBe('2026-12');
  });
  test('else this month, else the first shown', () => {
    expect(inspectedMonth(shown, null, '2026-11')?.month).toBe('2026-11');
    expect(inspectedMonth(shown, '2027-03', '2026-11')?.month).toBe('2026-11');
    expect(inspectedMonth(shown, '2027-03', '2025-01')?.month).toBe('2026-10');
  });
  test('with one month on the page, always that one', () => {
    expect(inspectedMonth([shown[2]], '2026-10', '2026-11')?.month).toBe('2026-12');
  });
});

describe('the month a cell is in', () => {
  test('in a row of figures: the names, then three cells a month', () => {
    expect(monthOfCell(0, false)).toBeNull();
    expect([1, 2, 3].map((i) => monthOfCell(i, false))).toEqual([0, 0, 0]);
    expect([4, 5, 6].map((i) => monthOfCell(i, false))).toEqual([1, 1, 1]);
    expect(monthOfCell(7, false)).toBe(2);
  });
  test('in the cards’ row: the corner, then one card a month', () => {
    expect(monthOfCell(0, true)).toBeNull();
    expect(monthOfCell(2, true)).toBe(1);
  });
});

