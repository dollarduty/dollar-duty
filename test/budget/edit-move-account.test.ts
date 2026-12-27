// Edit Transaction on the phone can pick another account: saving moves it there with the rest of the edit, as one
// change undone at once, the same way Move to account moves it (reconciled ones become Cleared).
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { movesAccount, saveTransaction } from '../../src/engine/edit';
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
        entityId: 'LOAN',
        accountName: 'Loan',
        accountType: 'OtherLiability',
        onBudget: false,
        sortableIndex: 5,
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

const draft = (accountId: string, over: Record<string, unknown> = {}) => ({
  accountId,
  transferAccountId: null,
  date: '2026-10-01',
  amount: -12,
  payee: { id: 'SHOP', name: 'Shop' },
  categoryId: 'FOOD',
  memo: 'lunch',
  cleared: false,
  flag: null,
  ...over,
});

describe('editing a transaction into another account', () => {
  it('saves the edit and the move as one change, undone at once', () => {
    const synced = base();
    const change = saveTransaction(draft('CASH'), { id: 'A', accountId: 'ACC', transferAccountId: null });
    expect(change).toMatchObject({ edit: 'A', set: { accountId: 'ACC' }, moveTo: 'CASH' });
    const out = record(emptyLog(), change, synced, ids());
    expect(out.done).toBe('moved-to-account');
    expect(out.log.acts).toHaveLength(1);
    expect(out.log.acts[0].label).toBe('Moved transaction: Shop to Cash');
    const a = fold(synced, out.log).entities.get('A');
    expect([a?.accountId, a?.amount, a?.memo, a?.categoryId]).toEqual(['CASH', -12, 'lunch', 'FOOD']);
    const undone = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities.get('A');
    expect([undone?.accountId, undone?.amount, undone?.memo ?? '']).toEqual(['ACC', -10, '']);
  });

  it('moves with nothing else changed', () => {
    const synced = base();
    const out = record(emptyLog(), { edit: 'A', set: {}, moveTo: 'CASH' }, synced, ids());
    expect(fold(synced, out.log).entities.get('A')?.accountId).toBe('CASH');
  });

  it('keeps the account when none is picked, and for a transfer edited from its other side', () => {
    expect(saveTransaction(draft('ACC'), { id: 'A', accountId: 'ACC', transferAccountId: null })).not.toHaveProperty(
      'moveTo',
    );
    expect(saveTransaction(draft('SAV'), { id: 'T', accountId: 'ACC', transferAccountId: 'SAV' })).not.toHaveProperty(
      'moveTo',
    );
    expect(movesAccount({ accountId: 'SAV' }, { accountId: 'ACC', transferAccountId: 'SAV' })).toBe(false);
    expect(movesAccount({ accountId: 'CASH' }, { accountId: 'ACC', transferAccountId: null })).toBe(true);
  });

  it('a reconciled one becomes Cleared in its new account, or Uncleared when marked so', () => {
    const synced = base();
    const moved = fold(
      synced,
      record(emptyLog(), { edit: 'R', set: {}, moveTo: 'CASH' }, synced, ids()).log,
    ).entities.get('R');
    expect([moved?.accountId, moved?.cleared]).toEqual(['CASH', 'Cleared']);
    const out = record(emptyLog(), { edit: 'R', set: { cleared: false }, moveTo: 'CASH' }, synced, ids());
    const un = fold(synced, out.log).entities.get('R');
    expect([un?.accountId, un?.cleared]).toEqual(['CASH', 'Uncleared']);
    const undone = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities.get('R');
    expect([undone?.accountId, undone?.cleared]).toEqual(['ACC', 'Reconciled']);
  });

  it('undoes after upload too: a reconciled one moved and marked uncleared is Reconciled again where it was', () => {
    const synced = base();
    for (const set of [{ cleared: false }, { amount: -35 }]) {
      const out = record(emptyLog(), { edit: 'R', set, moveTo: 'CASH' }, synced, ids());
      const sent = new Map(fold(synced, out.log).entities);
      const back = toggle({ ...out.log, steps: [] }, out.entry, sent, ids())!;
      expect(back.refused).toBeUndefined();
      const r = fold(sent, back.log).entities.get('R');
      expect([r?.accountId, r?.cleared, r?.amount]).toEqual(['ACC', 'Reconciled', -30]);
    }
  });

  it('keeps the category when moved to a tracking account, as Move to account does', () => {
    const change = saveTransaction(draft('LOAN', { categoryId: null }), {
      id: 'A',
      accountId: 'ACC',
      transferAccountId: null,
    });
    expect(change).not.toHaveProperty('set.categoryId');
    const synced = base();
    const a = fold(synced, record(emptyLog(), change, synced, ids()).log).entities.get('A');
    expect([a?.accountId, a?.categoryId]).toEqual(['LOAN', 'FOOD']);
  });

  it('refuses what Move to account refuses: a hidden account, a split with a transfer line, given one now', () => {
    const synced = base();
    expect(record(emptyLog(), { edit: 'A', set: {}, moveTo: 'OLD' }, synced, ids()).done).toBe(null);
    expect(record(emptyLog(), { edit: 'S', set: {}, moveTo: 'CASH' }, synced, ids()).done).toBe('split-on-desktop');
    const lines = [
      { id: null, categoryId: 'FOOD', amount: -5, memo: '' },
      { id: null, categoryId: null, amount: -5, memo: '', transferAccountId: 'SAV' },
    ];
    expect(record(emptyLog(), { edit: 'A', set: { lines }, moveTo: 'CASH' }, synced, ids()).done).toBe(
      'split-on-desktop',
    );
  });
});
