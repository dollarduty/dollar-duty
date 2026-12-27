// Reconciling and adjusting a balance (src/engine/budget/changes/reconcile.ts) as desktop's Finish Reconciling and Adjust
// Balance do: what is marked, the adjustment transaction, the account's last reconciled date and balance, and undo.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { IMMEDIATE_INCOME, preYnabDebtCategoryId } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';

const synced = new Map<string, Entity>(
  [
    {
      entityType: 'account',
      entityId: 'ACC',
      accountName: 'Bank',
      accountType: 'Checking',
      onBudget: true,
      lastReconciledDate: null,
      lastReconciledBalance: 0,
    },
    {
      entityType: 'account',
      entityId: 'CARD',
      accountName: 'Card',
      accountType: 'CreditCard',
      onBudget: true,
      lastReconciledDate: null,
      lastReconciledBalance: 0,
    },
    { entityType: 'account', entityId: 'EMPTY', accountName: 'Empty', accountType: 'Savings', onBudget: true },
    {
      entityType: 'transaction',
      entityId: 'R',
      accountId: 'ACC',
      amount: 100,
      date: '2026-01-01',
      cleared: 'Reconciled',
    },
    {
      entityType: 'transaction',
      entityId: 'C1',
      accountId: 'ACC',
      amount: -20,
      date: '2026-01-05',
      cleared: 'Cleared',
    },
    { entityType: 'transaction', entityId: 'C2', accountId: 'ACC', amount: -5, date: '2026-01-20', cleared: 'Cleared' },
    {
      entityType: 'transaction',
      entityId: 'U',
      accountId: 'ACC',
      amount: -7,
      date: '2026-01-03',
      cleared: 'Uncleared',
    },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

describe('reconciling', () => {
  it('marks the cleared transactions up to the statement date reconciled when the balances agree', () => {
    const out = record(emptyLog(), { reconcile: 'ACC', date: '2026-01-10', balance: 80 }, synced, ids());
    expect(out.done).toBe('account-reconciled');
    const e = fold(synced, out.log).entities;
    expect(['R', 'C1', 'C2', 'U'].map((id) => e.get(id)?.cleared)).toEqual([
      'Reconciled',
      'Reconciled',
      'Cleared',
      'Uncleared',
    ]);
    // markReconciled keeps the reconciled balance from before it marks the cleared ones.
    expect(e.get('ACC')).toMatchObject({ lastReconciledDate: '2026-01-10', lastReconciledBalance: 100 });
    const undone = toggle(out.log, out.entry, synced, ids());
    const back = fold(synced, undone!.log).entities;
    expect(back.get('C1')?.cleared).toBe('Cleared');
    expect(back.get('ACC')).toMatchObject({ lastReconciledDate: null, lastReconciledBalance: 0 });
  });

  it('changes nothing when unbalanced, unless asked to adjust, which adds desktop’s reconciled adjustment', () => {
    expect(record(emptyLog(), { reconcile: 'ACC', date: '2026-01-10', balance: 70 }, synced, ids())).toMatchObject({
      done: 'reconcile-unbalanced',
      entry: '',
    });
    const out = record(emptyLog(), { reconcile: 'ACC', date: '2026-01-10', balance: 70, adjust: true }, synced, ids());
    const e = fold(synced, out.log).entities;
    const adj = e.get('ID1');
    expect(adj).toMatchObject({
      accountId: 'ACC',
      amount: -10,
      date: '2026-01-10',
      cleared: 'Reconciled',
      memo: 'Entered automatically by YNAB',
      categoryId: IMMEDIATE_INCOME,
    });
    expect(e.get(String(adj?.payeeId))?.name).toBe('Reconciliation Balance Adjustment');
    expect(e.get('ACC')).toMatchObject({ lastReconciledBalance: 90 });
    const back = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities;
    // Not uploaded yet: undoing it leaves no trace of the adjustment.
    expect(back.get('ID1')).toBeUndefined();
    expect(back.get('C1')?.cleared).toBe('Cleared');
  });

  it('puts a liability’s adjustment in its Pre-YNAB Debt category', () => {
    const out = record(
      emptyLog(),
      { reconcile: 'CARD', date: '2026-01-10', balance: -50, adjust: true },
      synced,
      ids(),
    );
    const e = fold(synced, out.log).entities;
    expect(e.get('ID1')).toMatchObject({ amount: -50, categoryId: preYnabDebtCategoryId('CARD') });
    expect(e.get(preYnabDebtCategoryId('CARD'))).toMatchObject({ entityType: 'category', name: 'Card' });
  });
});

describe('adjusting a balance', () => {
  it('adds a manual adjustment for the difference to the working balance, cleared and dated today', () => {
    const out = record(emptyLog(), { adjustBalance: 'ACC', balance: 60, date: '2026-02-01' }, synced, ids());
    expect(out.done).toBe('balance-adjusted');
    const e = fold(synced, out.log).entities;
    expect(e.get('ID1')).toMatchObject({
      amount: -8,
      date: '2026-02-01',
      cleared: 'Cleared',
      memo: 'Entered automatically by YNAB',
    });
    expect(e.get(String(e.get('ID1')?.payeeId))?.name).toBe('Manual Balance Adjustment');
    expect(record(emptyLog(), { adjustBalance: 'ACC', balance: 68, date: '2026-02-01' }, synced, ids()).done).toBe(
      null,
    );
  });

  it('gives an empty account its starting balance', () => {
    const e = fold(
      synced,
      record(emptyLog(), { adjustBalance: 'EMPTY', balance: 40, date: '2026-02-01' }, synced, ids()).log,
    ).entities;
    expect(e.get('ID1')).toMatchObject({ amount: 40, cleared: 'Cleared', categoryId: IMMEDIATE_INCOME, memo: null });
    expect(e.get(String(e.get('ID1')?.payeeId))?.name).toBe('Starting Balance');
  });
});
