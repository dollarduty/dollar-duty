// Add Transaction from a category's menu (touch and hold on the Budget tab) starts the new transaction in that
// category: an outflow, or an inflow when the category is income (To be Budgeted), as YNAB's iPhone app does.
import { describe, expect, it } from 'vitest';
import { initialForm } from '../../src/ui/sheets/entry/entry-form';

const TODAY = '2026-12-18';

describe('a transaction started from a category', () => {
  it('starts in that category, as an outflow', () => {
    const form = initialForm(null, 'CHK', TODAY, TODAY, false, { id: 'RENT', income: false });
    expect(form.categoryId).toBe('RENT');
    expect(form.kind).toBe('out');
  });

  it('starts as an inflow from an income category', () => {
    const form = initialForm(null, 'CHK', TODAY, TODAY, false, { id: 'INCOME', income: true });
    expect(form.categoryId).toBe('INCOME');
    expect(form.kind).toBe('in');
  });

  it("leaves an edited transaction's own category alone", () => {
    const original = { id: 't', accountId: 'CHK', amount: -500, categoryId: 'FOOD', date: TODAY } as Parameters<
      typeof initialForm
    >[0];
    expect(initialForm(original, 'CHK', TODAY, TODAY, false, { id: 'RENT', income: false }).categoryId).toBe('FOOD');
  });
});
