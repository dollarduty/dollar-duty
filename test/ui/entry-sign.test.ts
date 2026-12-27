// UI-07: picking a payee or an income category may turn a blank amount to Inflow, never one already typed, so the sign
// a person entered cannot change behind them (src/ui/sheets/entry/entry-form.ts).
import { describe, expect, it } from 'vitest';
import type { Payee } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { entryReducer, initialForm, type Lists } from '../../src/ui/sheets/entry/entry-form';

const account = {
  id: 'CHK',
  name: 'CHK',
  onBudget: true,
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
};
const employer: Payee = {
  id: 'P1',
  name: 'Employer',
  autoFillCategoryId: 'INCOME',
  autoFillMemo: '',
  autoFillAmount: 0,
  rules: [],
  used: true,
};
const refund: Payee = {
  id: 'P2',
  name: 'Refund',
  autoFillCategoryId: 'INCOME',
  autoFillMemo: '',
  autoFillAmount: -7,
  rules: [],
  used: true,
};
const lists = {
  accounts: [account],
  categories: [{ id: 'INCOME', name: 'Income', group: 'Income', income: true }],
  payees: [employer, refund],
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Lists;
const ALL = { category: true, memo: true, amount: true };
const blank = () => initialForm(null, 'CHK', '2026-11-04');
const typed = () => ({ ...blank(), amountText: '25' });
const category = (f: ReturnType<typeof blank>) =>
  entryReducer(f, { type: 'pickCategory', categoryId: 'INCOME', income: true });
const payee = (f: ReturnType<typeof blank>, p: Payee) =>
  entryReducer(f, { type: 'pickPayee', payee: { id: p.id, name: p.name }, lists, autofill: ALL, fresh: true });

describe('the sign of an entry (UI-07)', () => {
  it('turns a blank amount to Inflow for an income category', () => {
    expect(category(blank()).kind).toBe('in');
    expect(category({ ...blank(), amountText: '0' }).kind).toBe('in');
    expect(payee(blank(), employer).kind).toBe('in');
  });

  it('keeps the sign of an amount already typed when an income category is picked', () => {
    expect(category(typed()).kind).toBe('out');
    expect(payee(typed(), employer).kind).toBe('out');
  });

  it("keeps the sign of an existing transaction's amount", () => {
    const outflow = initialForm(
      { id: 'T', accountId: 'CHK', amount: -25, date: '2026-11-01' } as never,
      'CHK',
      '2026-11-04',
    );
    expect(category(outflow).kind).toBe('out');
  });

  it("keeps the sign of the payee's own amount when it fills one in", () => {
    const f = payee(blank(), refund);
    expect([f.amountText, f.kind]).toEqual(['7', 'out']);
  });
});
