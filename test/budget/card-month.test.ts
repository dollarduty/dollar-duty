// The card inspector's month (engine/budget/totals/card-month.ts): prior balance, spending and payments make the current balance, over
// two months with a payment, a refund and more rows than a register lists. Made-up fixture figures only.
import { describe, expect, test } from 'vitest';
import { cardMonth, shortToPayOff } from '../../src/engine/budget/totals';
import type { Account, Transaction } from '../../src/engine/budget/model';

const accounts = [
  { id: 'card', type: 'CreditCard', onBudget: true, balance: -100 },
  { id: 'other-card', type: 'CreditCard', onBudget: true, balance: 0 },
  { id: 'loc', type: 'LineofCredit', onBudget: true, balance: -400 },
  { id: 'bank', type: 'Checking', onBudget: true, balance: 900 },
] as unknown as Account[];

const row = (date: string, amount: number, over: Partial<Transaction> = {}) =>
  ({ date, amount, payee: 'Shop', transferAccountId: null, ...over }) as Transaction;

const rows = [
  row('2026-12-02', -5), // after the months asked for
  row('2026-11-20', 80, { transferAccountId: 'bank', payee: 'Transfer : Bank' }),
  row('2026-11-18', 12.34), // a refund
  row('2026-11-12', 20, { transferAccountId: 'other-card' }), // a balance moved, not a payment
  row('2026-11-09', 30, {
    lines: [
      { id: 'a', categoryId: null, amount: 50, memo: '', transfer: true, transferAccountId: 'bank' },
      { id: 'b', categoryId: 'x', amount: -20, memo: '', transfer: false },
    ],
  }),
  // More than a register lists at first.
  ...Array.from({ length: 70 }, (_, i) => row(`2026-11-${String((i % 8) + 1).padStart(2, '0')}`, -0.1)),
  row('2026-10-15', 25, { transferAccountId: 'bank' }),
  row('2026-10-10', -40.2),
  row('2026-10-01', -200.1, { payee: 'Starting Balance' }),
];

describe('a card’s month', () => {
  test('prior balance, spending and payments make the current balance, to the cent', () => {
    expect(cardMonth(rows, accounts, '2026-10', 2)).toEqual({
      prior: -200.1,
      spending: -40.2,
      payments: 25,
      current: -215.3,
    });
    // 70 × -0.10, the refund, the balance moved and the split's own -20.
    expect(cardMonth(rows, accounts, '2026-11', 2)).toEqual({
      prior: -215.3,
      spending: 5.34,
      payments: 130,
      current: -79.96,
    });
  });
  test('a month with nothing carries the balance', () => {
    expect(cardMonth(rows, accounts, '2027-01', 2)).toEqual({
      prior: -84.96,
      spending: 0,
      payments: 0,
      current: -84.96,
    });
  });
});

describe('what is left to assign to pay off the balance', () => {
  const usd = { digits: 2 };
  const id = 'Category/PreYNABDebt/loc';
  const short = (available: number, month = '2026-12', target?: Parameters<typeof shortToPayOff>[2]) =>
    shortToPayOff(id, [0, 0, available], target, accounts, month, '2026-12-22', usd);
  test('is what a line of credit owes beyond what its category holds', () => {
    expect(short(150.1)).toBe(249.9);
    expect(short(400)).toBe(0);
    expect(short(500)).toBe(0);
  });
  test('is not said for a month gone by, or a balance being paid off by a date', () => {
    expect(short(0, '2026-11')).toBe(0);
    expect(short(0, '2026-12', { payoff: true } as Parameters<typeof shortToPayOff>[2])).toBe(0);
  });
});
