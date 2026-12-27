// Desktop's register actions on a selection, each one change undone at once: Mark as Cleared / Uncleared
// (Register.setClear leaves reconciled ones), Categorize As (bulkCategorize leaves splits), a flag, Approve; and Make
// recurring / Move to scheduler (ScheduledTransaction.createScheduledTransactionFromTransaction).
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const TODAY = '2026-10-26';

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
        entityId: 'HOUSE',
        accountName: 'House',
        accountType: 'OtherAsset',
        onBudget: false,
        sortableIndex: 3,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'RENT',
        name: 'Rent',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Food',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 2,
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
        cleared: 'Uncleared',
        accepted: true,
        flag: 'Red',
      },
      {
        entityType: 'transaction',
        entityId: 'B',
        accountId: 'ACC',
        date: '2026-10-02',
        amount: -20,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: false,
        dateEnteredFromSchedule: TODAY,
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
          { entityType: 'subTransaction', entityId: 'S2', parentTransactionId: 'S', amount: -15, categoryId: 'RENT' },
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
        cleared: 'Uncleared',
        accepted: false,
        dateEnteredFromSchedule: TODAY,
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
        accepted: false,
        dateEnteredFromSchedule: TODAY,
        targetAccountId: 'ACC',
        transferTransactionId: 'T',
      },
      {
        entityType: 'transaction',
        entityId: 'H',
        accountId: 'HOUSE',
        date: '2026-10-05',
        amount: 100,
        payeeId: 'SHOP',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'M',
        accountId: 'ACC',
        date: '2026-10-06',
        amount: -9,
        payeeId: 'SHOP',
        categoryId: 'FOOD',
        cleared: 'Uncleared',
        accepted: false,
        source: 'Imported',
        matchedTransactions: [{ entityId: 'BANK1' }],
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const ALL = ['A', 'B', 'R', 'S', 'T', 'T2', 'H', 'M'];

describe('actions on a selection', () => {
  it('marks every one cleared but the reconciled, approving what it clears, as one act undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ALL, set: { cleared: true } }, synced, ids());
    expect(out.done).toBe('marked-cleared');
    expect(out.log.acts).toHaveLength(1);
    const e = fold(synced, out.log).entities;
    expect(['A', 'B', 'T', 'T2', 'H', 'M'].map((id) => e.get(id)?.cleared)).toEqual([
      'Cleared',
      'Cleared',
      'Cleared',
      'Cleared',
      'Cleared',
      'Cleared',
    ]);
    expect(e.get('R')?.cleared).toBe('Reconciled');
    // Both sides of the transfer are approved once each; a matched import keeps waiting for desktop.
    expect([e.get('B')?.accepted, e.get('T')?.accepted, e.get('T2')?.accepted, e.get('M')?.accepted]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(
      out.log.acts[0].facts
        .filter((f) => f.field === 'accepted')
        .map((f) => f.key)
        .sort(),
    ).toEqual(['B', 'T', 'T2']);
    const back = toggle(out.log, out.entry, synced, ids());
    expect(back?.refused).toBeUndefined();
    const undone = fold(synced, back!.log).entities;
    expect(ALL.map((id) => [undone.get(id)?.cleared, undone.get(id)?.accepted])).toEqual(
      ALL.map((id) => [synced.get(id)?.cleared, synced.get(id)?.accepted]),
    );
  });

  it('marks them uncleared without approving, leaving reconciled ones', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ['R', 'S', 'B'], set: { cleared: false } }, synced, ids());
    expect(out.done).toBe('marked-uncleared');
    const e = fold(synced, out.log).entities;
    expect([e.get('R')?.cleared, e.get('S')?.cleared, e.get('B')?.cleared, e.get('B')?.accepted]).toEqual([
      'Reconciled',
      'Uncleared',
      'Uncleared',
      false,
    ]);
    expect(record(emptyLog(), { selection: ['R', 'A'], set: { cleared: false } }, synced, ids()).done).toBe(null);
  });

  it('categorizes all but splits, transfers and tracking accounts, without approving', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ALL, set: { categoryId: 'RENT' } }, synced, ids());
    expect(out.done).toBe('transactions-categorized');
    expect(out.log.acts[0].label).toBe('Categorized 4 transactions as Rent');
    const e = fold(synced, out.log).entities;
    expect(['A', 'B', 'R', 'M'].map((id) => e.get(id)?.categoryId)).toEqual(['RENT', 'RENT', 'RENT', 'RENT']);
    expect([e.get('S')?.categoryId, e.get('T')?.categoryId, e.get('H')?.categoryId]).toEqual([
      'Category/__Split__',
      null,
      null,
    ]);
    expect(e.get('B')?.accepted).toBe(false);
    // To no category, and never to something that isn't one.
    expect(
      fold(synced, record(emptyLog(), { selection: ['A'], set: { categoryId: null } }, synced, ids()).log).entities.get(
        'A',
      )?.categoryId,
    ).toBe(null);
    expect(record(emptyLog(), { selection: ['A'], set: { categoryId: 'SHOP' } }, synced, ids()).done).toBe(null);
  });

  it('flags them', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ['A', 'B'], set: { flag: 'Blue' } }, synced, ids());
    expect(out.done).toBe('flag-changed');
    const e = fold(synced, out.log).entities;
    expect([e.get('A')?.flag, e.get('B')?.flag]).toEqual(['Blue', 'Blue']);
  });

  it('approves those for review, each side of a transfer once, and a matched import with its copies emptied', () => {
    const synced = base();
    const out = record(emptyLog(), { selection: ['T', 'T2', 'B', 'A', 'M'], set: { approved: true } }, synced, ids());
    expect(out.done).toBe('transactions-approved');
    expect(out.log.acts[0].facts.map((f) => [f.key, f.field])).toEqual([
      ['T', 'accepted'],
      ['T2', 'accepted'],
      ['B', 'accepted'],
      ['M', 'accepted'],
      ['M', 'matchedCopies'],
    ]);
  });
});

describe('a transaction to a schedule', () => {
  it('makes it recurring: a Monthly schedule like it, next after today, the transaction kept', () => {
    const synced = base();
    const out = record(emptyLog(), { toSchedule: 'A', move: false, today: TODAY }, synced, ids());
    expect(out.done).toBe('schedule-added');
    const e = fold(synced, out.log).entities;
    const s = [...e.values()].find((x) => x.entityType === 'scheduledTransaction' && !x.isTombstone);
    // Jan 31 a month on is Feb 28, then the 28th each month, as desktop goes.
    expect(s).toMatchObject({
      accountId: 'ACC',
      frequency: 'Monthly',
      date: '2026-10-28',
      amount: -10,
      payeeId: 'SHOP',
      categoryId: 'FOOD',
      memo: 'weekly',
      flag: 'Red',
    });
    expect(e.get('A')?.isTombstone).toBeFalsy();
  });

  it('moves it to the scheduler: Once on its date, and the transaction deleted, undone at once', () => {
    const synced = base();
    const out = record(emptyLog(), { toSchedule: 'S', move: true, today: TODAY }, synced, ids());
    expect(out.done).toBe('moved-to-scheduler');
    const e = fold(synced, out.log).entities;
    const s = [...e.values()].find((x) => x.entityType === 'scheduledTransaction' && !x.isTombstone);
    expect(s).toMatchObject({ frequency: 'Once', date: '2026-10-03', amount: -40, categoryId: 'Category/__Split__' });
    expect(((s?.subTransactions ?? []) as Entity[]).map((l) => [l.categoryId, l.amount])).toEqual([
      ['FOOD', -25],
      ['RENT', -15],
    ]);
    expect(e.get('S')?.isTombstone).toBe(true);
    const back = toggle(out.log, out.entry, synced, ids())!;
    const undone = fold(synced, back.log).entities;
    expect(undone.get('S')?.isTombstone).toBeFalsy();
    expect([...undone.values()].some((x) => x.entityType === 'scheduledTransaction' && !x.isTombstone)).toBe(false);
  });

  it('moves a transfer with both its sides', () => {
    const synced = base();
    const out = record(emptyLog(), { toSchedule: 'T', move: true, today: TODAY }, synced, ids());
    const e = fold(synced, out.log).entities;
    expect([e.get('T')?.isTombstone, e.get('T2')?.isTombstone]).toEqual([true, true]);
    expect([...e.values()].find((x) => x.entityType === 'scheduledTransaction')).toMatchObject({
      accountId: 'ACC',
      amount: -50,
      targetAccountId: 'SAV',
    });
  });

  it('waits to move one not yet uploaded', () => {
    const synced = base();
    const added = record(
      emptyLog(),
      {
        add: {
          accountId: 'ACC',
          transferAccountId: null,
          date: '2026-10-10',
          amount: -5,
          payee: { id: 'SHOP', name: 'Shop' },
          categoryId: 'FOOD',
          memo: '',
          cleared: false,
          flag: null,
        },
      },
      synced,
      ids(),
    );
    const id = [...fold(synced, added.log).entities.values()].find(
      (x) => x.entityType === 'transaction' && x.date === '2026-10-10',
    )!.entityId;
    expect(record(added.log, { toSchedule: id, move: true, today: TODAY }, synced, ids()).done).toBe(
      'schedule-after-sync',
    );
    expect(record(added.log, { toSchedule: id, move: false, today: TODAY }, synced, ids()).done).toBe('schedule-added');
  });
});
