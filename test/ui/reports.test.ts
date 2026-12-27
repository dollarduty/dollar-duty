// The reports' numbers (src/engine/budget/reports/month-spending.ts): what each one adds up from the budget's months.
import { describe, expect, it } from 'vitest';
import type { Category, CategoryMonth, Month } from '../../src/engine/budget/model';
import { budgetedVsSpent, spendingByGroup } from '../../src/engine/budget/reports';

const cat = (id: string, group: string, income = false): Category => ({ id, name: id, group, income });
const month = (m: string, categories: Record<string, CategoryMonth>): Month => ({
  month: m,
  notBudgetedLastMonth: 0,
  overspentLastMonth: 0,
  income: 0,
  budgeted: 0,
  outflows: 0,
  remaining: 0,
  availableToBudget: 0,
  categories,
  note: '',
  notes: {},
  waiting: [],
  hasData: true,
  scheduled: {},
  upcoming: {},
});

const categories = [
  cat('PAY', 'Income', true),
  cat('FOOD', 'Everyday'),
  cat('FUEL', 'Everyday'),
  cat('RENT', 'Home'),
  cat('GIFT', 'Fun'),
];

describe('spending by group', () => {
  it("adds each group's money out, most first, leaving out income, refunds and groups that spent nothing", () => {
    const march = month('2026-03', {
      PAY: [0, 5000, 0],
      FOOD: [300, -120, 180],
      FUEL: [100, -80, 20],
      RENT: [1000, -1000, 0],
      GIFT: [0, 40, 40],
    });
    expect(spendingByGroup(categories, march)).toEqual([
      { group: 'Home', spent: 1000, categories: [{ id: 'RENT', name: 'RENT', spent: 1000 }] },
      {
        group: 'Everyday',
        spent: 200,
        categories: [
          { id: 'FOOD', name: 'FOOD', spent: 120 },
          { id: 'FUEL', name: 'FUEL', spent: 80 },
        ],
      },
    ]);
  });
});

describe('budgeted vs spent', () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04'].map((m, i) =>
    month(m, { FOOD: [100 * (i + 1), -50 * i, 0] }),
  );

  it('takes the months up to the last one asked for, oldest first', () => {
    expect(budgetedVsSpent(months, 'FOOD', '2026-03', 2)).toEqual([
      { month: '2026-02', budgeted: 200, spent: 50 },
      { month: '2026-03', budgeted: 300, spent: 100 },
    ]);
  });

  it('reads a category missing from a month as nothing', () => {
    expect(budgetedVsSpent(months, 'NONE', '2026-01', 12)).toEqual([{ month: '2026-01', budgeted: 0, spent: 0 }]);
  });
});
