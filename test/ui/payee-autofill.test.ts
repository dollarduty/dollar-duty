// What picking a payee fills in on the entry form (src/ui/sheets/entry/entry-form.ts), as desktop's applyToNew does
// with its Payee Settings autofill boxes: the category on any transaction, the memo and amount only on a new one,
// and only what is still blank.
import { describe, expect, it } from 'vitest';
import { DESKTOP_AUTOFILL } from '../../src/engine/budget/changes';
import type { Payee } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { entryReducer, initialForm, type Lists } from '../../src/ui/sheets/entry/entry-form';

const account = (id: string, onBudget: boolean) => ({
  id,
  name: id,
  onBudget,
  type: 'Checking',
  note: '',
  hidden: false,
  deletable: false,
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  nextCheckNumber: 1,
  toReconcile: [],
  transactions: [],
  more: false,
});
const shop: Payee = {
  id: 'P1',
  name: 'Shop',
  autoFillCategoryId: 'FOOD',
  autoFillMemo: 'weekly',
  autoFillAmount: -42.5,
  rules: [],
  used: true,
};
const lists = {
  accounts: [account('CHK', true), account('HOUSE', false)],
  categories: [{ id: 'FOOD', name: 'Groceries', group: 'Everyday', income: false }],
  payees: [shop],
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Lists;
const ALL = { category: true, memo: true, amount: true };
const pick = (form: ReturnType<typeof initialForm>, autofill = ALL, fresh = true) =>
  entryReducer(form, { type: 'pickPayee', payee: { id: 'P1', name: 'Shop' }, lists, autofill, fresh });

describe('payee autofill', () => {
  it('fills in only the category by default, as desktop does', () => {
    const f = pick(initialForm(null, 'CHK', '2026-10-26'), DESKTOP_AUTOFILL);
    expect([f.categoryId, f.memo, f.amountText]).toEqual(['FOOD', '', '']);
  });

  it('fills in the memo and amount of a new transaction when chosen', () => {
    const f = pick(initialForm(null, 'CHK', '2026-10-26'));
    expect([f.categoryId, f.memo, f.amountText, f.kind]).toEqual(['FOOD', 'weekly', '42.5', 'out']);
  });

  it('keeps what was already typed, and leaves an existing transaction’s memo and amount alone', () => {
    const typed = { ...initialForm(null, 'CHK', '2026-10-26'), memo: 'mine', amountText: '3' };
    expect([pick(typed).memo, pick(typed).amountText]).toEqual(['mine', '3']);
    const editing = pick(initialForm(null, 'CHK', '2026-10-26'), ALL, false);
    expect([editing.categoryId, editing.memo, editing.amountText]).toEqual(['FOOD', '', '']);
  });

  it('fills in no category in an account off the budget, or when the category box is off', () => {
    expect(pick(initialForm(null, 'HOUSE', '2026-10-26')).categoryId).toBe('');
    expect(pick(initialForm(null, 'CHK', '2026-10-26'), { ...ALL, category: false }).categoryId).toBe('');
  });
});
