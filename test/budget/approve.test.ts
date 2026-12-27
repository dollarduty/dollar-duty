// Approving and rejecting what the scheduler (or an import) entered, as desktop's register does:
// approving one side of a transfer approves the other; changing, clearing or reconciling a transaction approves it.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { readBudget } from '../../src/engine/budget/view/view';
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
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'RENT',
        name: 'Rent',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'LANDLORD', name: 'Landlord', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:ACC', name: 'Transfer : Bank', enabled: true },
      // Entered by desktop's scheduler, not yet approved.
      {
        entityType: 'transaction',
        entityId: 'RENT_2026-10-15_0',
        accountId: 'ACC',
        date: '2026-10-15',
        amount: -700,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
        cleared: 'Uncleared',
        accepted: false,
        dateEnteredFromSchedule: TODAY,
      },
      // A scheduled transfer, both sides entered unapproved.
      {
        entityType: 'transaction',
        entityId: 'MOVE_2026-10-20_0',
        accountId: 'ACC',
        date: '2026-10-20',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: null,
        cleared: 'Cleared',
        accepted: false,
        dateEnteredFromSchedule: TODAY,
        targetAccountId: 'SAV',
        transferTransactionId: 'MOVE_2026-10-20_0_T_0',
      },
      {
        entityType: 'transaction',
        entityId: 'MOVE_2026-10-20_0_T_0',
        accountId: 'SAV',
        date: '2026-10-20',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: false,
        dateEnteredFromSchedule: TODAY,
        targetAccountId: 'ACC',
        transferTransactionId: 'MOVE_2026-10-20_0',
      },
      // Entered by hand.
      {
        entityType: 'transaction',
        entityId: 'HAND',
        accountId: 'ACC',
        date: '2026-10-01',
        amount: -5,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
        cleared: 'Uncleared',
        accepted: true,
      },
      // An import matched to one entered by hand.
      {
        entityType: 'transaction',
        entityId: 'MATCHED',
        accountId: 'ACC',
        date: '2026-10-02',
        amount: -9,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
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

const rowsOf = (synced: Map<string, Entity>, log = emptyLog()) =>
  readBudget(synced, log, {}, '2026-10').accounts.flatMap((a) => a.transactions);
const review = (synced: Map<string, Entity>, log = emptyLog()) =>
  rowsOf(synced, log)
    .filter((t) => t.review)
    .map((t) => t.id)
    .sort();

describe('transactions for review', () => {
  it('marks the ones the scheduler entered, or an import matched, and not the ones entered by hand', () => {
    expect(review(base())).toEqual(['MATCHED', 'MOVE_2026-10-20_0', 'MOVE_2026-10-20_0_T_0', 'RENT_2026-10-15_0']);
  });

  it('approves one, writing only accepted, and undoes it', () => {
    const synced = base();
    const out = record(emptyLog(), { approve: 'RENT_2026-10-15_0' }, synced, ids());
    expect(out.done).toBe('transaction-approved');
    expect(out.log.acts[0].facts).toEqual([
      { key: 'RENT_2026-10-15_0', field: 'accepted', before: false, after: true },
    ]);
    const e = fold(synced, out.log).entities.get('RENT_2026-10-15_0');
    expect(e).toMatchObject({ accepted: true, cleared: 'Uncleared', amount: -700, dateEnteredFromSchedule: TODAY });
    expect(review(synced, out.log)).not.toContain('RENT_2026-10-15_0');
    const back = toggle(out.log, out.entry, synced, ids())!;
    expect(fold(synced, back.log).entities.get('RENT_2026-10-15_0')?.accepted).toBe(false);
  });

  it('approves both sides of a transfer, from either side', () => {
    for (const id of ['MOVE_2026-10-20_0', 'MOVE_2026-10-20_0_T_0']) {
      const synced = base();
      const out = record(emptyLog(), { approve: id }, synced, ids());
      const e = fold(synced, out.log).entities;
      expect([e.get('MOVE_2026-10-20_0')?.accepted, e.get('MOVE_2026-10-20_0_T_0')?.accepted]).toEqual([true, true]);
    }
  });

  it('does nothing for one already approved, and approves a matched import as desktop does (P.1)', () => {
    const synced = base();
    expect(record(emptyLog(), { approve: 'HAND' }, synced, ids()).done).toBe(null);
    const matched = record(emptyLog(), { approve: 'MATCHED' }, synced, ids());
    expect(matched.done).toBe('transaction-approved');
    expect(fold(synced, matched.log).entities.get('MATCHED')).toMatchObject({
      accepted: true,
      matchedTransactions: [],
    });
  });

  it('rejects one by deleting it', () => {
    const synced = base();
    const out = record(emptyLog(), { remove: 'RENT_2026-10-15_0' }, synced, ids());
    expect(out.done).toBe('transaction-deleted');
    expect(fold(synced, out.log).entities.get('RENT_2026-10-15_0')?.isTombstone).toBe(true);
  });

  it('approves one that is changed, or cleared, but not one marked uncleared', () => {
    const synced = base();
    const edited = record(emptyLog(), { edit: 'RENT_2026-10-15_0', set: { amount: -720 } }, synced, ids());
    expect(fold(synced, edited.log).entities.get('RENT_2026-10-15_0')).toMatchObject({ amount: -720, accepted: true });

    const cleared = record(emptyLog(), { edit: 'RENT_2026-10-15_0', set: { cleared: true } }, synced, ids());
    expect(cleared.done).toBe('marked-cleared');
    expect(fold(synced, cleared.log).entities.get('RENT_2026-10-15_0')).toMatchObject({
      cleared: 'Cleared',
      accepted: true,
    });

    const uncleared = record(emptyLog(), { edit: 'MOVE_2026-10-20_0', set: { cleared: false } }, synced, ids());
    expect(uncleared.done).toBe('marked-uncleared');
    expect(fold(synced, uncleared.log).entities.get('MOVE_2026-10-20_0')).toMatchObject({
      cleared: 'Uncleared',
      accepted: false,
    });

    // An edit that changes nothing approves nothing.
    expect(record(emptyLog(), { edit: 'RENT_2026-10-15_0', set: { amount: -700 } }, synced, ids()).done).toBe(null);

    // A matched import keeps its match, so an edit leaves it for review.
    const matched = record(emptyLog(), { edit: 'MATCHED', set: { memo: 'x' } }, synced, ids());
    expect(fold(synced, matched.log).entities.get('MATCHED')).toMatchObject({ memo: 'x', accepted: false });
  });

  it('approves what reconciling marks reconciled, and the other side of its transfer', () => {
    const synced = base();
    // Only the transfer's Bank side is cleared: -50.
    const out = record(emptyLog(), { reconcile: 'ACC', date: TODAY, balance: -50 }, synced, ids());
    expect(out.done).toBe('account-reconciled');
    const e = fold(synced, out.log).entities;
    expect(e.get('MOVE_2026-10-20_0')).toMatchObject({ cleared: 'Reconciled', accepted: true });
    expect(e.get('MOVE_2026-10-20_0_T_0')).toMatchObject({ cleared: 'Uncleared', accepted: true });
    expect(e.get('RENT_2026-10-15_0')?.accepted).toBe(false);
  });
});
