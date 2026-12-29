// Picking a payee fills in the same things on the phone's form and in the desktop's row, whatever the payee is set to.
import { describe, expect, it } from 'vitest';
import type { Payee } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { blankRow, pickPayee, type RegisterLists } from '../../src/desktop/model/register';
import { entryReducer, initialForm, type Lists } from '../../src/ui/sheets/entry/entry-form';

const payee = (id: string, set: Partial<Payee>) => ({ id, name: id, rules: [], used: true, ...set }) as Payee;
const lists = {
  accounts: [
    { id: 'CHK', onBudget: true },
    { id: 'HOUSE', onBudget: false },
  ],
  categories: [
    { id: 'FOOD', name: 'Groceries', group: 'Everyday', income: false },
    { id: 'PAY', name: 'Available this month', group: 'Income', income: true },
  ],
  payees: [
    payee('Corner shop', { autoFillCategoryId: 'FOOD', autoFillMemo: 'weekly', autoFillAmount: -42.5 }),
    payee('Work', { autoFillCategoryId: 'PAY', autoFillAmount: 1200 }),
    payee('Corner shop two', {}),
    payee('Corner shop three', { categorization: 'none' }),
  ],
  currency: currencyOf('en_US', 'USD', 'en_US'),
} as unknown as Lists & RegisterLists;
const ALL = { category: true, memo: true, amount: true };

/** The payees picked one after the other in `account`, on each view: what the transaction then holds. */
function both(account: string, ...names: string[]) {
  let form = initialForm(null, account, '2026-11-05');
  let row = blankRow(account, '2026-11-05');
  for (const name of names) {
    const p = { id: name, name };
    form = entryReducer(form, { type: 'pickPayee', payee: p, lists, autofill: ALL, fresh: true });
    row = pickPayee(row, { payee: p }, lists, ALL);
  }
  const phone = {
    category: form.categoryId || null,
    guessed: form.categoryGuess?.why ?? null,
    memo: form.memo,
    amount: Number(form.amountText) * (form.kind === 'in' ? 1 : -1) || 0,
  };
  const desktop = {
    category: row.categoryId,
    guessed: row.categoryGuess?.why ?? null,
    memo: row.memo,
    amount: Number(row.inflow) - Number(row.outflow) || 0,
  };
  expect(desktop).toEqual(phone);
  return phone;
}

describe('a payee picked on either view', () => {
  it('fills in its own category, memo and amount', () => {
    expect(both('CHK', 'Corner shop')).toEqual({ category: 'FOOD', guessed: null, memo: 'weekly', amount: -42.5 });
    expect(both('CHK', 'Work')).toMatchObject({ category: 'PAY', amount: 1200 });
  });

  it('has a category guessed from a like payee, and none in an account off the budget', () => {
    expect(both('CHK', 'Corner shop two')).toMatchObject({ category: 'FOOD', guessed: 'similar' });
    expect(both('HOUSE', 'Corner shop two').category).toBeNull();
  });

  it('gives up a category guessed for the payee before when it has its own, or is set to take none', () => {
    expect(both('CHK', 'Corner shop two', 'Work')).toMatchObject({ category: 'PAY', guessed: null });
    expect(both('CHK', 'Corner shop two', 'Corner shop three')).toMatchObject({ category: null, guessed: null });
  });

  it('keeps a category that was filled in as the payee’s own', () => {
    expect(both('CHK', 'Corner shop', 'Work').category).toBe('FOOD');
  });
});
