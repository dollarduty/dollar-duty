// Budget math rules, each checked against the desktop code that implements it (see src/engine/core/math.ts), on the
// numbers the Budget and Accounts screens show for a folder's entities. Desktop's own ids are spelled out here as
// they are in the files, so the test does not borrow the code's names for them.

import { runs } from '../support/runs';
import { describe, expect, it } from 'vitest';
import { thisMonth } from '../support/clock';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';

const IMMEDIATE_INCOME = 'Category/__ImmediateIncome__';
const DEFERRED_INCOME = 'Category/__DeferredIncome__';
const SPLIT = 'Category/__Split__';
const UNCATEGORIZED = 'Category/__Uncategorized__';

const e = (entityId: string, entityType: string, fields: Record<string, unknown> = {}): Entity => ({
  entityId,
  entityType,
  entityVersion: 'A-1',
  ...fields,
});
const base = () => [
  e('acct', 'account', { onBudget: true, accountName: 'Checking' }),
  e('card', 'account', { onBudget: true, accountName: 'Card', accountType: 'CreditCard' }),
  e('off', 'account', { onBudget: false, accountName: 'House' }),
  e('M', 'masterCategory', { type: 'OUTFLOW', name: 'Everyday' }),
  e('food', 'category', { masterCategoryId: 'M', type: 'OUTFLOW', name: 'Food' }),
  e('rent', 'category', { masterCategoryId: 'M', type: 'OUTFLOW', name: 'Rent' }),
  e('MB/2026-01', 'monthlyBudget', { month: '2026-01-01' }),
  e('MB/2026-02', 'monthlyBudget', { month: '2026-02-01' }),
  e('MB/2026-03', 'monthlyBudget', { month: '2026-03-01' }),
];
const txn = (id: string, date: string, amount: number, categoryId: string | null, more: Record<string, unknown> = {}) =>
  e(id, 'transaction', { accountId: 'acct', date, amount, categoryId, cleared: 'Uncleared', ...more });
const mcb = (month: string, cat: string, budgeted: number, overspendingHandling: string | null = null) =>
  e(`MCB/${month}/${cat}`, 'monthlyCategoryBudget', {
    categoryId: cat,
    budgeted,
    overspendingHandling,
    parentMonthlyBudgetId: `MB/${month}`,
  });
const show = (entities: Entity[]) =>
  readBudget(new Map(entities.map((x) => [x.entityId, x])), undefined, undefined, thisMonth());
const month = (r: ReturnType<typeof show>, m: string) => r.months.find((x) => x.month === m)!;
/** A category's [budgeted, activity, available] in a month. */
const row = (r: ReturnType<typeof show>, m: string, id: string) => month(r, m).categories[id];

describe('desktop budget rules', () => {
  it('income for this month and for next month (InflowMonthOffset)', () => {
    const r = show([
      ...base(),
      txn('i1', '2026-01-05', 1000, IMMEDIATE_INCOME),
      txn('i2', '2026-01-20', 500, DEFERRED_INCOME),
    ]);
    expect(month(r, '2026-01')).toMatchObject({ income: 1000, availableToBudget: 1000 });
    // February starts with January's leftover, and the income held for it.
    expect(month(r, '2026-02')).toMatchObject({ notBudgetedLastMonth: 1000, income: 500, availableToBudget: 1500 });
  });

  it('a positive balance rolls over; overspending comes out of next month and the category restarts at zero', () => {
    const r = show([
      ...base(),
      txn('i', '2026-01-01', 1000, IMMEDIATE_INCOME),
      mcb('2026-01', 'food', 100),
      txn('s', '2026-01-10', -150, 'food'),
      mcb('2026-01', 'rent', 300),
    ]);
    expect(row(r, '2026-01', 'food')).toEqual([100, -150, -50, 'cash']);
    expect(month(r, '2026-01').availableToBudget).toBe(600);
    expect(row(r, '2026-02', 'food')).toEqual([0, 0, 0]);
    expect(row(r, '2026-02', 'rent')).toEqual([0, 0, 300]);
    expect(month(r, '2026-02')).toMatchObject({ overspentLastMonth: 50, availableToBudget: 550 });
  });

  it('credit-card overspending is not treated differently (no cash/credit split in desktop 4.3.855)', () => {
    const r = show([...base(), txn('s', '2026-01-10', -150, 'food', { accountId: 'card' })]);
    expect(month(r, '2026-02')).toMatchObject({ overspentLastMonth: 150, availableToBudget: -150 });
  });

  it('"Confined" keeps the negative balance in the category, and later months inherit the setting', () => {
    const r = show([...base(), mcb('2026-01', 'food', 0, 'Confined'), txn('s', '2026-01-10', -150, 'food')]);
    expect(month(r, '2026-02').overspentLastMonth).toBe(0);
    expect(row(r, '2026-02', 'food')).toEqual([0, 0, -150, 'carry']);
    expect(row(r, '2026-03', 'food')).toEqual([0, 0, -150, 'carry']);
  });

  it('splits count per sub-transaction; tombstoned sub-transactions do not', () => {
    const split = txn('sp', '2026-01-10', -100, SPLIT, {
      subTransactions: [
        e('s1', 'subTransaction', { amount: -60, categoryId: 'food' }),
        e('s2', 'subTransaction', { amount: -40, categoryId: 'rent' }),
        e('s3', 'subTransaction', { amount: -999, categoryId: 'rent', isTombstone: true }),
      ],
    });
    const r = show([...base(), split]);
    expect([row(r, '2026-01', 'food')[1], row(r, '2026-01', 'rent')[1]]).toEqual([-60, -40]);
  });

  it('transfers between budget accounts touch no category; to a tracking account they need one', () => {
    const r = show([
      ...base(),
      txn('t1', '2026-01-10', -500, null, { targetAccountId: 'card', transferTransactionId: 't2' }),
      txn('t2', '2026-01-10', 500, null, { accountId: 'card', targetAccountId: 'acct', transferTransactionId: 't1' }),
      txn('t3', '2026-01-11', -200, null, { targetAccountId: 'off' }),
    ]);
    const jan = month(r, '2026-01');
    expect(jan.categories[UNCATEGORIZED][1]).toBe(-200);
    expect(Object.values(jan.categories).reduce((sum, c) => sum + c[1], 0)).toBe(-200);
  });

  it('tracking-account transactions and deleted transactions are ignored by the budget', () => {
    const r = show([
      ...base(),
      txn('a', '2026-01-10', -50, 'food', { accountId: 'off' }),
      txn('b', '2026-01-10', -50, 'food', { isTombstone: true }),
    ]);
    expect(row(r, '2026-01', 'food')[1]).toBe(0);
  });

  it('account balances: cleared includes reconciled; working is cleared plus uncleared', () => {
    const r = show([
      ...base(),
      txn('a', '2026-01-01', 100, null, { cleared: 'Reconciled' }),
      txn('b', '2026-01-02', 20, null, { cleared: 'Cleared' }),
      txn('c', '2026-01-03', -5.5, null),
    ]);
    expect(r.accounts.find((a) => a.id === 'acct')).toMatchObject({ cleared: 120, uncleared: -5.5 });
  });

  it('flags amounts that are not whole paise', () => {
    expect(show([...base(), txn('x', '2026-01-01', 1.005, 'food')]).irregular).toHaveLength(1);
    expect(show([...base(), txn('x', '2026-01-01', 1.05, 'food')]).irregular).toHaveLength(0);
  });
});

import fc from 'fast-check';

describe('money is conserved', () => {
  it('every month: money in budget accounts = category balances + Available to Budget + income held for next month', () => {
    const cats = ['food', 'rent', null, IMMEDIATE_INCOME, DEFERRED_INCOME];
    const t = fc.record({
      day: fc.integer({ min: 1, max: 28 }),
      mon: fc.integer({ min: 1, max: 3 }),
      amount: fc.integer({ min: -50000, max: 50000 }).map((p) => p / 100),
      cat: fc.constantFrom(...cats),
      acct: fc.constantFrom('acct', 'card', 'off'),
      target: fc.constantFrom(null, 'card', 'off'),
    });
    const b = fc.record({
      mon: fc.integer({ min: 1, max: 3 }),
      cat: fc.constantFrom('food', 'rent'),
      amount: fc.integer({ min: 0, max: 50000 }).map((p) => p / 100),
      confined: fc.boolean(),
    });
    fc.assert(
      fc.property(
        fc.array(t, { maxLength: 40 }),
        fc.uniqueArray(b, { selector: (x) => `${x.mon}/${x.cat}`, maxLength: 6 }),
        (txns, budgets) => {
          const ents = [
            ...base(),
            ...txns.flatMap((x, i) => {
              const date = `2026-0${x.mon}-${String(x.day).padStart(2, '0')}`;
              const target = x.cat ? null : x.target;
              const row = txn(`t${i}`, date, x.amount, x.cat, { accountId: x.acct, targetAccountId: target });
              // A transfer always has its other side in the target account.
              return target
                ? [row, txn(`t${i}_T_0`, date, -x.amount, null, { accountId: target, targetAccountId: x.acct })]
                : [row];
            }),
            ...budgets.map((x) => mcb(`2026-0${x.mon}`, x.cat, x.amount, x.confined ? 'Confined' : null)),
          ];
          const r = show(ents);
          const paise = (n: number) => Math.round(n * 100);
          for (const m of r.months) {
            let cash = 0;
            txns.forEach((x) => {
              if (`2026-0${x.mon}` > m.month) return;
              const p = Math.round(x.amount * 100);
              if (x.acct !== 'off') cash += p;
              const target = x.cat ? null : x.target;
              if (target && target !== 'off') cash -= p;
            });
            // Income for next month, received this month, is held apart until then.
            const held = txns
              .filter((x) => x.cat === DEFERRED_INCOME && `2026-0${x.mon}` === m.month && x.acct !== 'off')
              .reduce((sum, x) => sum + paise(x.amount), 0);
            const balances = Object.values(m.categories).reduce((sum, c) => sum + paise(c[2]), 0);
            expect(cash).toBe(balances + paise(m.availableToBudget) + held);
          }
        },
      ),
      { numRuns: runs(500), seed: 3 },
    );
  });
});
