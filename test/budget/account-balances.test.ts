// Account balances come from the same integer sums as the budget (computeBudget), as desktop rounds each amount
// to the currency's decimals before adding it (CurrencyUtilities.as:24); totals are integer sums too.
import { expect, it } from 'vitest';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';

const tx = (id: string, accountId: string, amount: number, cleared = 'Cleared') =>
  ({
    entityId: id,
    entityType: 'transaction',
    accountId,
    date: '2026-10-02',
    amount,
    cleared,
    categoryId: null,
  }) as Entity;

it('sums account balances in minor units, one amount at a time, and totals them the same way', () => {
  const entities = [
    { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
    { entityId: 'CHK', entityType: 'account', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
    { entityId: 'SAV', entityType: 'account', accountName: 'Savings', onBudget: false, sortableIndex: 1 },
    // Each half paisa rounds up on its own, as desktop rounds it on entry: three make 0.03, not round(0.015).
    tx('T1', 'CHK', 0.005),
    tx('T2', 'CHK', 0.005),
    tx('T3', 'CHK', 0.005),
    tx('T4', 'CHK', 0.1, 'Uncleared'),
    tx('T5', 'SAV', 0.2),
  ] as Entity[];
  const view = readBudget(new Map(entities.map((e) => [e.entityId, e])), undefined, {}, '2026-10');
  const chk = view.accounts.find((a) => a.id === 'CHK');
  expect(chk).toMatchObject({ cleared: 0.03, uncleared: 0.1, balance: 0.13 });
  expect(view.accountTotals).toEqual({ onBudget: 0.13, offBudget: 0.2, all: 0.33, hidden: 0 });
});

it('keeps hidden accounts out of the visible list and totals, in their own group total', () => {
  const entities = [
    { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
    { entityId: 'CHK', entityType: 'account', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
    { entityId: 'OLD', entityType: 'account', accountName: 'Old Card', onBudget: true, hidden: true, sortableIndex: 1 },
    tx('T1', 'CHK', 100),
    tx('T2', 'OLD', -40),
  ] as Entity[];
  const view = readBudget(new Map(entities.map((e) => [e.entityId, e])), undefined, {}, '2026-10');
  expect(view.accounts.map((a) => a.id)).toEqual(['CHK']);
  expect(view.hiddenAccounts).toMatchObject([{ id: 'OLD', name: 'Old Card', balance: -40 }]);
  expect(view.accountTotals).toEqual({ onBudget: 100, offBudget: 0, all: 100, hidden: -40 });
});
