// Desktop's Move to account (Register.moveToAccount): transactions or scheduled ones change account as one
// change undone at once; a transfer's other side follows; none move when one is a transfer to or from that account,
// and only one reconciled one moves at a time, cleared.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const base = (): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Savings',
        accountType: 'Savings',
        onBudget: true,
        sortableIndex: 2,
      },
      {
        entityType: 'account',
        entityId: 'CASH',
        accountName: 'Cash',
        accountType: 'Cash',
        onBudget: true,
        sortableIndex: 3,
      },
      {
        entityType: 'account',
        entityId: 'OLD',
        accountName: 'Old',
        accountType: 'Cash',
        onBudget: true,
        hidden: true,
        sortableIndex: 4,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      {
        entityType: 'payee',
        entityId: 'Payee/Transfer:SAV',
        name: 'Transfer : Savings',
        enabled: true,
        targetAccountId: 'SAV',
      },
      {
        entityType: 'payee',
        entityId: 'Payee/Transfer:ACC',
        name: 'Transfer : Bank',
        enabled: true,
        targetAccountId: 'ACC',
      },
      {
        entityType: 'transaction',
        entityId: 'A',
        accountId: 'ACC',
        date: '2026-10-01',
        amount: -10,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'B',
        accountId: 'ACC',
        date: '2026-10-02',
        amount: -20,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Cleared',
        accepted: false,
      },
      {
        entityType: 'transaction',
        entityId: 'R',
        accountId: 'ACC',
        date: '2026-09-01',
        amount: -30,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Reconciled',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'R2',
        accountId: 'ACC',
        date: '2026-09-02',
        amount: -31,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Reconciled',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'T',
        accountId: 'ACC',
        date: '2026-10-04',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
        targetAccountId: 'SAV',
        transferTransactionId: 'T2',
      },
      {
        entityType: 'transaction',
        entityId: 'T2',
        accountId: 'SAV',
        date: '2026-10-04',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
        targetAccountId: 'ACC',
        transferTransactionId: 'T',
      },
      {
        entityType: 'transaction',
        entityId: 'S',
        accountId: 'ACC',
        date: '2026-10-03',
        amount: -40,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        cleared: 'Uncleared',
        accepted: true,
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'S1', parentTransactionId: 'S', amount: -25, categoryId: 'FOOD' },
          {
            entityType: 'subTransaction',
            entityId: 'S2',
            parentTransactionId: 'S',
            amount: -15,
            categoryId: null,
            targetAccountId: 'SAV',
            transferTransactionId: 'S2T',
          },
        ],
      },
      {
        entityType: 'scheduledTransaction',
        entityId: 'P',
        accountId: 'ACC',
        date: '2026-11-01',
        frequency: 'Monthly',
        amount: -9,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'scheduledTransaction',
        entityId: 'PT',
        accountId: 'ACC',
        date: '2026-11-01',
        frequency: 'Monthly',
        amount: -100,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: null,
        targetAccountId: 'SAV',
        cleared: 'Uncleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

describe('moving transactions to another account', () => {
  it('moves them as one change, leaving everything else, undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'CASH', ids: ['A', 'B'] }, synced, ids());
    expect(out.done).toBe('moved-to-account');
    expect(out.log.acts).toHaveLength(1);
    expect(out.log.acts[0].label).toBe('Moved 2 transactions to Cash');
    const e = fold(synced, out.log).entities;
    expect([e.get('A'), e.get('B')].map((t) => [t?.accountId, t?.categoryId, t?.cleared, t?.accepted])).toEqual([
      ['CASH', 'FOOD', 'Uncleared', true],
      ['CASH', 'FOOD', 'Cleared', false],
    ]);
    const back = toggle(out.log, out.entry, synced, ids())!;
    expect(back.refused).toBeUndefined();
    const undone = fold(synced, back.log).entities;
    expect([undone.get('A')?.accountId, undone.get('B')?.accountId]).toEqual(['ACC', 'ACC']);
  });

  it('skips one already there, and moves nothing to a hidden account', () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'ACC', ids: ['A'] }, synced, ids());
    expect(out.done).toBe(null);
    expect(record(emptyLog(), { moveTo: 'OLD', ids: ['A'] }, synced, ids()).done).toBe(null);
    expect(record(emptyLog(), { moveTo: 'CASH', ids: ['A', 'nope'] }, synced, ids()).log.acts[0].label).toBe(
      'Moved 1 transaction to Cash',
    );
  });

  it("moves a transfer's side, the other side now naming the new account, and back on undo", () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'CASH', ids: ['T'] }, synced, ids());
    expect(out.done).toBe('moved-to-account');
    const e = fold(synced, out.log).entities;
    expect([e.get('T')?.accountId, e.get('T')?.targetAccountId, e.get('T')?.payeeId]).toEqual([
      'CASH',
      'SAV',
      'Payee/Transfer:SAV',
    ]);
    expect([e.get('T2')?.accountId, e.get('T2')?.targetAccountId, e.get('T2')?.payeeId]).toEqual([
      'SAV',
      'CASH',
      'Payee/Transfer:CASH',
    ]);
    expect(e.get('Payee/Transfer:CASH')).toMatchObject({ name: 'Transfer : Cash', targetAccountId: 'CASH' });
    const undone = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities;
    expect([undone.get('T')?.accountId, undone.get('T2')?.targetAccountId, undone.get('T2')?.payeeId]).toEqual([
      'ACC',
      'ACC',
      'Payee/Transfer:ACC',
    ]);
  });

  it('moves none when one is a transfer to or from that account, or both sides of one move', () => {
    const synced = base();
    expect(record(emptyLog(), { moveTo: 'SAV', ids: ['A', 'T'] }, synced, ids()).done).toBe('transfer-into-account');
    expect(record(emptyLog(), { moveTo: 'ACC', ids: ['T2'] }, synced, ids()).done).toBe('transfer-into-account');
    expect(record(emptyLog(), { moveTo: 'CASH', ids: ['T', 'T2'] }, synced, ids()).done).toBe('transfer-into-account');
  });

  it('leaves a split with a transfer to desktop', () => {
    expect(record(emptyLog(), { moveTo: 'CASH', ids: ['S'] }, base(), ids()).done).toBe('split-on-desktop');
  });

  it('moves one reconciled transaction, cleared now, but not two', () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'CASH', ids: ['R', 'A'] }, synced, ids());
    expect(out.done).toBe('moved-to-account');
    const e = fold(synced, out.log).entities;
    expect([e.get('R')?.accountId, e.get('R')?.cleared]).toEqual(['CASH', 'Cleared']);
    expect(fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities.get('R')).toMatchObject({
      accountId: 'ACC',
      cleared: 'Reconciled',
    });
    expect(record(emptyLog(), { moveTo: 'CASH', ids: ['R', 'R2'] }, synced, ids()).done).toBe(
      'reconciled-one-at-a-time',
    );
  });
});

describe('moving scheduled transactions to another account', () => {
  it('moves a schedule, undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'CASH', ids: ['P', 'PT'] }, synced, ids());
    expect(out.log.acts[0].label).toBe('Moved 2 scheduled transactions to Cash');
    const e = fold(synced, out.log).entities;
    expect([e.get('P')?.accountId, e.get('PT')?.accountId, e.get('PT')?.targetAccountId]).toEqual([
      'CASH',
      'CASH',
      'SAV',
    ]);
    const undone = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities;
    expect([undone.get('P')?.accountId, undone.get('PT')?.accountId]).toEqual(['ACC', 'ACC']);
  });

  it('moves no scheduled transfer to the account it goes to', () => {
    expect(record(emptyLog(), { moveTo: 'SAV', ids: ['PT'] }, base(), ids()).done).toBe('transfer-into-account');
  });
});

describe('a move sent after desktop changed the transfer', () => {
  it('waits rather than make a transfer from an account to itself', () => {
    const synced = base();
    const out = record(emptyLog(), { moveTo: 'CASH', ids: ['T'] }, synced, ids());
    // Desktop meanwhile moved the other side into Cash.
    const later = new Map(synced);
    later.set('T2', { ...synced.get('T2')!, accountId: 'CASH' });
    later.set('T', { ...synced.get('T')!, targetAccountId: 'CASH' });
    const e = fold(later, out.log).entities;
    expect([e.get('T')?.accountId, e.get('T')?.targetAccountId]).toEqual(['ACC', 'CASH']);
  });
});
