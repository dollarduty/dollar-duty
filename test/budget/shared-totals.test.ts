// Totals worked out once for every view: a group's on the phone and on the desktop, and what changed between two
// months' transactions. Made-up figures only.
import { describe, expect, test } from 'vitest';
import { sliceChanges } from '../../src/engine/budget/charts';
import type { CategoryMonth } from '../../src/engine/budget/model';
import type { SliceLine } from '../../src/engine/budget/reports';
import { groupTotals } from '../../src/engine/budget/totals';
import { currencyOf } from '../../src/engine/core/currency';
import { visibleGroups } from '../../src/ui/tabs/budget/budget-view';

const usd = currencyOf('en_US', 'USD', 'en_US');
const yen = currencyOf('ja_JP', 'JPY', 'ja_JP');

describe('a group on the phone', () => {
  const cats = ['rent', 'food', 'unlisted'].map((id) => ({ id, name: id }));
  const categories: Record<string, CategoryMonth> = { rent: [0.1, -0.7, 10.05], food: [0.2, -0.1, -3.015] };

  test.each([
    ['cents', usd, { budgeted: 0.3, activity: -0.8, available: 7.04 }],
    ['whole yen', yen, { budgeted: 0, activity: -1, available: 7 }],
  ])('has the desktop’s totals, in %s, whatever a filter hides', (_, currency, expected) => {
    const desktop = groupTotals(
      { categories },
      cats.map((c) => c.id),
      currency,
    );
    expect(desktop).toEqual(expected);
    const [group] = visibleGroups([['Bills', cats]], categories, 'overspent', currency);
    expect(group.rows.map((r) => r.c.id)).toEqual(['food']);
    expect({ budgeted: group.budgeted, activity: group.outflows, available: group.available }).toEqual(expected);
  });
});

describe('what changed since the month before', () => {
  const line = (categoryId: string | null, amount: number) =>
    ({ categoryId, category: categoryId ?? 'Uncategorized', amount }) as SliceLine;

  test('each category’s difference, the biggest first, up or down, and none that is the same to the cent', () => {
    const now = [line('food', 0.1), line('food', 0.2), line('fun', 5), line(null, 2)];
    const was = [line('food', 0.3), line('fuel', 40), line(null, 1)];
    expect(sliceChanges(now, was, 2)).toEqual([
      { key: 'fuel', label: 'fuel', now: 0, was: 40, by: -40 },
      { key: 'fun', label: 'fun', now: 5, was: 0, by: 5 },
      { key: '', label: 'Uncategorized', now: 2, was: 1, by: 1 },
    ]);
  });
});
