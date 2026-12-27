// What makes up a category's Activity figure (view.ts activityParts, the budget page's Activity popover): the pieces the
// budget's own math counts, so they always add up to the figure, where the category's search would not.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { activityParts, readBudget } from '../../src/engine/budget/view/view';
import { categoryBudgetId, preYnabDebtCategoryId, UNCATEGORIZED } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';
import { budget } from '../support/search-budget';

const MONTH = '2026-10';
const PAYMENT = preYnabDebtCategoryId('CARD');
const withMonth = () => {
  const b = budget();
  const add = (e: Record<string, unknown>) => b.set(String(e.entityId), e as Entity);
  add({ entityType: 'monthlyBudget', entityId: 'MonthlyBudget/2026-10', month: '2026-10-01' });
  add({
    entityType: 'monthlyCategoryBudget',
    entityId: categoryBudgetId(MONTH, 'FOOD'),
    categoryId: 'FOOD',
    budgeted: 200,
  });
  // Groceries on the card before it was paid (so not out of money the card held), which what Groceries holds funds in full.
  add({
    entityType: 'transaction',
    entityId: 'T10',
    accountId: 'CARD',
    date: '2026-10-04',
    amount: -30,
    payeeId: 'SHOP',
    categoryId: 'FOOD',
    cleared: 'Uncleared',
    accepted: true,
  });
  return b;
};
const cell = (b: Map<string, Entity>, id: string, rules: 'ynab4' | 'nynab') =>
  readBudget(b, emptyLog(), {}, MONTH, rules).months.find((m) => m.month === MONTH)?.categories[id]?.[1];
const pieces = (r: ReturnType<typeof activityParts>) => [
  ...r.rows.map((t) => [t.id, r.amounts[t.id]]),
  ...r.moved.map((m) => [m.name, m.amount]),
];

describe('a category’s activity, piece by piece', () => {
  it('a category’s transactions, a split by its lines in the category alone', () => {
    const r = activityParts(withMonth(), emptyLog(), 'FOOD', MONTH);
    expect(pieces(r)).toEqual([
      ['T3', -70],
      ['T10', -30],
      ['T1', -40],
    ]);
    expect(r.total).toBe(-140);
  });
  it('Uncategorized: what has no category and leaves the budget, not every transaction (as its search would find)', () => {
    const b = withMonth();
    const r = activityParts(b, emptyLog(), UNCATEGORIZED, MONTH);
    expect(r.rows.map((t) => t.id).sort()).toEqual(['T7', 'T9']);
    expect(r.total).toBe(-83);
    expect(r.total).toBe(cell(b, UNCATEGORIZED, 'ynab4'));
  });
  it('on nYNAB’s rules a card’s payment category: the payments, and the card spending each category funded', () => {
    const b = withMonth();
    const r = activityParts(b, emptyLog(), PAYMENT, MONTH, 'nynab');
    expect(pieces(r)).toEqual([
      ['T6_T_0', -50],
      ['Everyday: Groceries', 30],
    ]);
    expect(r.total).toBe(-20);
    expect(r.total).toBe(cell(b, PAYMENT, 'nynab'));
  });
  it('a month with nothing in the category is empty', () => {
    expect(activityParts(withMonth(), emptyLog(), 'GAS', '2026-12')).toEqual({
      rows: [],
      amounts: {},
      moved: [],
      total: 0,
    });
  });
});
