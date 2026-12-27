// Adding an account (src/engine/budget/changes/record.ts, fields.ts) as desktop's Add Account does:
// the account at the end of the list, its transfer payee, and its starting balance, owed money going to the account's
// Pre-YNAB Debt category.
import { describe, expect, it } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const synced = new Map<string, Entity>(
  [
    { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
    { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true, sortableIndex: 1073741823 },
    {
      entityType: 'masterCategory',
      entityId: 'MasterCategory/__Hidden__',
      name: 'Hidden Categories',
      sortableIndex: -1073741824,
    },
    { entityType: 'masterCategory', entityId: 'A4', name: 'Giving', sortableIndex: 1879048191 },
    { entityType: 'payee', entityId: 'SB', name: 'Starting Balance', enabled: false },
    { entityType: 'monthlyBudget', entityId: 'MB/2025-01', month: '2025-01-01', note: null },
    { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01', note: null },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const add = (over: Partial<Extract<Change, { addAccount: unknown }>> = {}): Change => ({
  addAccount: { name: 'Visa', type: 'CreditCard', onBudget: true },
  balance: -500,
  date: '2026-10-27',
  ...over,
});

describe('adding an account', () => {
  it('puts it at the end of the list, with its transfer payee and its starting balance owed to Pre-YNAB Debt', () => {
    const out = record(emptyLog(), add(), synced, ids());
    expect(out.done).toBe('account-added');
    const e = fold(synced, out.log).entities;
    expect(e.get('ID1')).toMatchObject({
      entityType: 'account',
      accountName: 'Visa',
      accountType: 'CreditCard',
      onBudget: true,
      hidden: false,
      sortableIndex: 1610612735,
      lastEnteredCheckNumber: -1,
      lastReconciledBalance: 0,
      lastReconciledDate: null,
    });
    expect(e.get('Payee/Transfer:ID1')).toMatchObject({ name: 'Transfer : Visa', targetAccountId: 'ID1' });
    expect(e.get('ID2')).toMatchObject({
      accountId: 'ID1',
      amount: -500,
      payeeId: 'SB',
      cleared: 'Cleared',
      categoryId: 'Category/PreYNABDebt/ID1',
      date: '2026-10-27',
    });
    // After Uncategorized (0) and before Income (1073741823), the first of desktop's own after it.
    expect(e.get('MasterCategory/__PreYNABDebtMaster__')).toMatchObject({
      name: 'Pre-YNAB Debt',
      type: 'OUTFLOW',
      deleteable: true,
      expanded: true,
      sortableIndex: 536870911,
    });
    expect(e.get('Category/PreYNABDebt/ID1')).toMatchObject({
      name: 'Visa',
      masterCategoryId: 'MasterCategory/__PreYNABDebtMaster__',
      sortableIndex: 0,
    });
    // Overspending confined in the budget's first month.
    expect(e.get('MCB/2025-01/Category/PreYNABDebt/ID1')).toMatchObject({
      overspendingHandling: 'Confined',
      budgeted: 0,
    });
  });

  it('puts money held, or nothing in an asset, into income, and nothing off budget', () => {
    const held = fold(
      synced,
      record(
        emptyLog(),
        add({ addAccount: { name: 'Wallet', type: 'Cash', onBudget: true }, balance: 20 }),
        synced,
        ids(),
      ).log,
    ).entities;
    expect(held.get('ID2')?.categoryId).toBe('Category/__ImmediateIncome__');
    expect(held.has('MasterCategory/__PreYNABDebtMaster__')).toBe(false);
    const empty = fold(
      synced,
      record(
        emptyLog(),
        add({ addAccount: { name: 'Wallet', type: 'Cash', onBudget: true }, balance: 0 }),
        synced,
        ids(),
      ).log,
    ).entities;
    expect(empty.get('ID2')?.categoryId).toBe('Category/__ImmediateIncome__');
    const off = fold(
      synced,
      record(
        emptyLog(),
        add({ addAccount: { name: 'House', type: 'OtherAsset', onBudget: false }, balance: 300000 }),
        synced,
        ids(),
      ).log,
    ).entities;
    expect(off.get('ID2')?.categoryId).toBeNull();
  });

  it('refuses a name another account has, in any case, an empty name, and a "`"', () => {
    expect(
      record(emptyLog(), add({ addAccount: { name: ' checking ', type: 'Checking', onBudget: true } }), synced, ids())
        .done,
    ).toBe('account-name-taken');
    expect(
      record(emptyLog(), add({ addAccount: { name: '  ', type: 'Checking', onBudget: true } }), synced, ids()).done,
    ).toBeNull();
    expect(
      record(emptyLog(), add({ addAccount: { name: 'a`b', type: 'Checking', onBudget: true } }), synced, ids()).done,
    ).toBeNull();
  });

  it('undone after it is sent, takes the account and what it brought with it', () => {
    const made = ids();
    const out = record(emptyLog(), add(), synced, made);
    const sent = fold(synced, out.log).entities;
    const undone = toggle({ ...out.log, steps: [] }, out.entry, sent, made);
    const e = fold(sent, undone?.log ?? emptyLog()).entities;
    for (const id of ['ID1', 'ID2', 'Payee/Transfer:ID1', 'Category/PreYNABDebt/ID1'])
      expect(e.get(id)?.isTombstone).toBe(true);
  });
});
