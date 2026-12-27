// The web register's selection actions that YNAB 4's lacks: Memo… on every selected row, Duplicate, Match by hand, and
// Export N Transactions. Each is one change undone at once.
import { describe, expect, it } from 'vitest';
import { exportBudget } from '../../src/engine/budget/reports/export';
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
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:ACC', name: 'Transfer : Bank', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'A',
        accountId: 'ACC',
        date: '2026-01-31',
        amount: -10,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        memo: 'weekly',
        cleared: 'Cleared',
        accepted: true,
        flag: 'Red',
        checkNumber: '7',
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
        entityId: 'S',
        accountId: 'ACC',
        date: '2026-10-03',
        amount: -40,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        cleared: 'Cleared',
        accepted: true,
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'S1', parentTransactionId: 'S', amount: -25, categoryId: 'FOOD' },
          { entityType: 'subTransaction', entityId: 'S2', parentTransactionId: 'S', amount: -15, categoryId: 'FOOD' },
        ],
      },
      {
        entityType: 'transaction',
        entityId: 'T',
        accountId: 'ACC',
        date: '2026-10-04',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: null,
        cleared: 'Cleared',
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
        cleared: 'Cleared',
        accepted: true,
        targetAccountId: 'ACC',
        transferTransactionId: 'T',
      },
      {
        entityType: 'transaction',
        entityId: 'IMP',
        accountId: 'ACC',
        date: '2026-10-07',
        amount: -60,
        payeeId: 'SHOP',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: false,
        source: 'Imported',
        YNABID: 'Transaction/YNAB:-60.00:2026-10-07:1',
      },
      {
        entityType: 'transaction',
        entityId: 'HAND',
        accountId: 'ACC',
        date: '2026-10-08',
        amount: -60,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        memo: 'by hand',
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'ODD',
        accountId: 'ACC',
        date: '2026-10-08',
        amount: -61,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}
const TODAY = '2026-12-15';

describe('Memo… on a selection', () => {
  it('sets one memo on every row that differs, as one act undone at once, leaving a transfer line’s other side out', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ['A', 'R', 'S', 'T'], set: { memo: '  trip ' } }, synced, ids());
    expect(out.done).toBe('memo-changed');
    expect(out.log.acts).toHaveLength(1);
    const e = fold(synced, out.log).entities;
    expect(['A', 'R', 'S', 'T'].map((id) => e.get(id)?.memo)).toEqual(['trip', 'trip', 'trip', 'trip']);
    const back = toggle(out.log, out.entry, synced, ids());
    const undone = fold(synced, back!.log).entities;
    expect(['A', 'R', 'S', 'T'].map((id) => undone.get(id)?.memo ?? null)).toEqual(['weekly', null, null, null]);
  });
  it('clears memos with an empty one, and does nothing where none differ', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ['A'], set: { memo: '' } }, synced, ids());
    expect(fold(synced, out.log).entities.get('A')?.memo ?? '').toBe('');
    expect(record(emptyLog(), { selection: ['A'], set: { memo: 'weekly' } }, synced, ids()).done).toBeNull();
  });
});

describe('Duplicate', () => {
  it('copies each row dated today and uncleared, keeping its flag and category but not its check number', () => {
    const synced = base();
    const out = record(emptyLog(), { duplicate: ['A', 'R'], today: TODAY }, synced, ids());
    expect(out.done).toBe('transactions-duplicated');
    expect(out.log.acts).toHaveLength(1);
    const e = fold(synced, out.log).entities;
    const made = [...e.values()].filter((x) => x.entityType === 'transaction' && !synced.has(x.entityId));
    expect(made).toHaveLength(2);
    expect(made.map((m) => [m.date, m.cleared, m.amount])).toEqual([
      [TODAY, 'Uncleared', -10],
      [TODAY, 'Uncleared', -30],
    ]);
    const a = made.find((m) => m.amount === -10);
    expect(a).toMatchObject({ flag: 'Red', categoryId: 'FOOD', memo: 'weekly', accountId: 'ACC' });
    expect(a?.checkNumber ?? '').toBe('');
    const back = toggle(out.log, out.entry, synced, ids());
    expect(
      [...fold(synced, back!.log).entities.values()].filter(
        (x) => x.entityType === 'transaction' && !x.isTombstone && !synced.has(x.entityId),
      ),
    ).toHaveLength(0);
  });
  it('copies a split with its lines and a transfer with both sides', () => {
    const synced = base();
    const out = record(emptyLog(), { duplicate: ['S', 'T'], today: TODAY }, synced, ids());
    const e = fold(synced, out.log).entities;
    const made = [...e.values()].filter((x) => x.entityType === 'transaction' && !synced.has(x.entityId));
    expect(made).toHaveLength(3);
    const split = made.find((m) => m.categoryId === 'Category/__Split__');
    expect(((split?.subTransactions as Entity[]) ?? []).map((s) => s.amount)).toEqual([-25, -15]);
    expect(
      made
        .filter((m) => m.transferTransactionId)
        .map((m) => m.accountId)
        .sort(),
    ).toEqual(['ACC', 'SAV']);
  });
});

describe('Match by hand', () => {
  it('makes the import and the row entered by hand one, with undo taking them apart', () => {
    const synced = base();
    const make = ids();
    const out = record(emptyLog(), { match: { bank: 'IMP', user: 'HAND' } }, synced, make);
    expect(out.done).toBe('matched');
    const e = fold(synced, out.log).entities;
    expect(e.get('IMP')).toMatchObject({ date: '2026-10-08', categoryId: 'FOOD', memo: 'by hand', amount: -60 });
    expect(((e.get('IMP')?.matchedTransactions as Entity[]) ?? []).length).toBe(2);
    expect(e.get('HAND')?.isTombstone).toBe(true);
    const un = record(out.log, { unmatch: 'IMP' }, synced, make);
    expect(un.done).toBe('unmatched');
    const after = fold(synced, un.log).entities;
    expect(after.get('HAND')?.isTombstone ?? false).toBe(false);
  });
  it('refuses two rows of other amounts, or two entered by hand', () => {
    const synced = base();
    expect(record(emptyLog(), { match: { bank: 'IMP', user: 'ODD' } }, synced, ids()).done).toBeNull();
    expect(record(emptyLog(), { match: { bank: 'A', user: 'HAND' } }, synced, ids()).done).not.toBe('matched');
  });
});

describe('Export N Transactions', () => {
  it('writes the selected rows as one Register file, and no budget file', () => {
    const synced = base();
    const files = exportBudget(synced, emptyLog(), 'Budget', 'csv', new Date('2026-12-15T10:00:00'), {
      register: 'all',
      name: 'All Accounts',
      query: '',
      ids: ['A', 'T'],
    });
    expect(files).toHaveLength(1);
    expect(files[0].name).toContain('Register.csv');
    const lines = files[0].text.trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(files[0].text).toContain('weekly');
    expect(files[0].text).not.toContain('by hand');
  });
});
