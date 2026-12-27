// The ledger gives commands the whole budget as plain records, whatever the file's own shapes are.
import { describe, expect, it } from 'vitest';
import type { Entity } from '../../src/engine/core/entity';
import { ledgerOf } from '../../src/engine/budget/view/ledger';

const e = (entityType: string, entityId: string, rest: Record<string, unknown> = {}): [string, Entity] => [
  entityId,
  { entityType, entityId, entityVersion: 'A-1', ...rest },
];

const ENTITIES = new Map<string, Entity>([
  e('account', 'chq', { accountName: 'Checking', lastReconciledDate: '2025-10-31', lastReconciledBalance: 12.5 }),
  e('account', 'sav', { accountName: 'Savings', hidden: true }),
  e('masterCategory', 'MasterCategory/__Hidden__', { name: 'Hidden Categories' }),
  e('masterCategory', 'home', { name: 'Home' }),
  e('category', 'food', { name: 'Food', masterCategoryId: 'home' }),
  e('category', 'old', { name: 'Home ` Rent ` home', masterCategoryId: 'MasterCategory/__Hidden__' }),
  e('category', 'spare', { name: 'Spare', masterCategoryId: 'home' }),
  e('payee', 'shop', { name: 'Shop' }),
  e('payee', 'gone', { name: 'Gone', isTombstone: true }),
  e('payee', 'Payee/Transfer:sav', { name: 'Transfer : Savings' }),
  e('monthlyCategoryBudget', 'MCB/2025-11/food', { categoryId: 'food', budgeted: 40 }),
  e('transaction', 't1', {
    accountId: 'chq',
    date: '2025-11-02',
    amount: -10.004,
    payeeId: 'shop',
    categoryId: 'food',
    cleared: 'Reconciled',
    memo: ' milk ',
    source: 'Imported',
  }),
  e('transaction', 't2', {
    accountId: 'chq',
    date: '2025-11-03',
    amount: -20,
    payeeId: 'Payee/Transfer:sav',
    targetAccountId: 'sav',
    transferTransactionId: 't2_T_0',
    cleared: 'Uncleared',
  }),
  e('transaction', 't3', {
    accountId: 'chq',
    date: '2025-11-03',
    amount: -30,
    payeeId: 'shop',
    categoryId: 'Category/__Split__',
    cleared: 'Cleared',
    subTransactions: [
      { entityType: 'subTransaction', entityId: 's1', categoryId: 'old', amount: -10 },
      { entityType: 'subTransaction', entityId: 's2', categoryId: 'spare', amount: -5, isTombstone: true },
      { entityType: 'subTransaction', entityId: 's3', categoryId: null, amount: -20, targetAccountId: 'sav' },
    ],
  }),
  e('transaction', 't4', { accountId: 'chq', date: '2025-11-09', amount: -1, categoryId: 'spare', isTombstone: true }),
  e('scheduledTransaction', 'r1', {
    accountId: 'chq',
    date: '2025-12-01',
    frequency: 'Monthly',
    amount: -5,
    payeeId: 'Payee/Transfer:sav',
    targetAccountId: 'sav',
  }),
]);
const LOOK = {
  currency: { digits: 2 },
  rules: 'ynab4' as const,
  categories: [{ id: 'food', name: 'Food' }],
  hiddenCategories: [{ id: 'old', name: 'Home: Rent' }],
};
const ledger = ledgerOf(ENTITIES, LOOK);

describe('ledger', () => {
  it('lists transactions newest first, with names, and without the deleted ones', () => {
    expect(ledger.transactions.map((t) => t.id)).toEqual(['t2', 't3', 't1']);
    expect(ledger.transaction('t1')).toMatchObject({
      accountName: 'Checking',
      payee: 'Shop',
      category: 'Food',
      amount: -10,
      memo: 'milk',
      cleared: true,
      reconciled: true,
      enteredByHand: false,
    });
    expect(ledger.transaction('t2')).toMatchObject({
      category: 'Transfer',
      transferAccountId: 'sav',
      transferAccountName: 'Savings',
      cleared: false,
    });
    expect(ledger.transaction('t4')).toBeUndefined();
  });

  it('gives a split its live lines, hidden categories under the name a person sees', () => {
    const t = ledger.transaction('t3');
    expect(t).toMatchObject({ split: true, category: 'Split (2)' });
    expect(t?.lines.map((l) => [l.id, l.category, l.amount, l.transferAccountName])).toEqual([
      ['s1', 'Home: Rent', -10, null],
      ['s3', 'Transfer', -20, 'Savings'],
    ]);
  });

  it('drafts a transaction as the entry form takes it', () => {
    expect(ledger.draft('t2')).toMatchObject({ accountId: 'chq', transferAccountId: 'sav', payee: null, amount: -20 });
    expect(ledger.draft('t3')?.lines).toEqual([
      { id: 's1', categoryId: 'old', amount: -10, memo: '' },
      { id: 's3', categoryId: null, amount: -20, memo: '', transferAccountId: 'sav' },
    ]);
  });

  it('knows accounts, categories, payees and schedules', () => {
    expect(ledger.account('chq')).toEqual({
      id: 'chq',
      name: 'Checking',
      hidden: false,
      lastReconciled: { date: '2025-10-31', balance: 12.5 },
    });
    expect(ledger.account('sav')).toMatchObject({ hidden: true, lastReconciled: { date: null, balance: 0 } });
    expect(ledger.category('old')).toEqual({
      id: 'old',
      name: 'Home: Rent',
      groupId: 'MasterCategory/__Hidden__',
      hidden: true,
    });
    expect(ledger.payees.map((p) => [p.id, p.transfer])).toEqual([
      ['shop', false],
      ['Payee/Transfer:sav', true],
    ]);
    expect(ledger.schedules).toMatchObject([
      {
        id: 'r1',
        payee: 'Transfer : Savings',
        categoryId: null,
        amount: -5,
        recurrence: { frequency: 'Monthly', date: '2025-12-01' },
      },
    ]);
    expect(ledger.payee('chq')).toBeUndefined();
  });

  it('counts a category as used by a transaction, a split line or money, and not by deleted ones', () => {
    expect(ledger.budgeted('2025-11', 'food')).toBe(40);
    expect(ledger.budgeted('2025-10', 'food')).toBe(0);
    expect(['food', 'old', 'spare'].map(ledger.categoryInUse)).toEqual([true, true, false]);
  });

  it('holds the same for a record a sync wrote again with nothing in it changed', () => {
    const again = new Map(ENTITIES).set('shop', {
      isTombstone: false,
      note: null,
      name: 'Shop',
      entityVersion: 'B-9',
      entityType: 'payee',
      entityId: 'shop',
    });
    const before = ledger.records().get('shop');
    const after = ledgerOf(again, LOOK).records().get('shop');
    expect(after?.revision).not.toBe(before?.revision);
    expect(JSON.stringify(after?.held())).toBe(JSON.stringify(before?.held()));
  });
});
