// Editing an account (src/engine/budget/changes/record.ts, fields.ts) as desktop's account editor does (AccountEditTooltip):
// a rename carries its transfer payee and Pre-YNAB Debt category along, and hiding switches its transfer payee off.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const DEBT = 'Category/PreYNABDebt/VISA';
const synced = new Map<string, Entity>(
  [
    {
      entityType: 'account',
      entityId: 'CHK',
      accountName: 'Checking',
      accountType: 'Checking',
      onBudget: true,
      hidden: false,
      note: null,
      sortableIndex: 0,
    },
    {
      entityType: 'account',
      entityId: 'VISA',
      accountName: 'Visa',
      accountType: 'CreditCard',
      onBudget: true,
      hidden: false,
      note: null,
      sortableIndex: 1073741823,
    },
    {
      entityType: 'payee',
      entityId: 'Payee/Transfer:VISA',
      name: 'Transfer : Visa',
      enabled: true,
      targetAccountId: 'VISA',
    },
    {
      entityType: 'masterCategory',
      entityId: 'MasterCategory/__PreYNABDebtMaster__',
      name: 'Pre-YNAB Debt',
      sortableIndex: 536870911,
    },
    {
      entityType: 'category',
      entityId: DEBT,
      name: 'Visa',
      masterCategoryId: 'MasterCategory/__PreYNABDebtMaster__',
      sortableIndex: 0,
    },
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

describe('editing an account', () => {
  it('renames it, its transfer payee and its debt category (a ":" becoming "-"), and saves its note and type', () => {
    const out = record(
      emptyLog(),
      { editAccount: 'VISA', set: { name: ' Visa: Gold ', note: 'Joint', type: 'LineofCredit' } },
      synced,
      ids(),
    );
    expect(out.done).toBe('account-saved');
    const e = fold(synced, out.log).entities;
    expect(e.get('VISA')).toMatchObject({ accountName: 'Visa: Gold', note: 'Joint', accountType: 'LineofCredit' });
    expect(e.get('Payee/Transfer:VISA')?.name).toBe('Transfer : Visa: Gold');
    expect(e.get(DEBT)?.name).toBe('Visa- Gold');
  });

  it('hides it with its transfer payee switched off, and undoes that', () => {
    const out = record(emptyLog(), { editAccount: 'VISA', set: { hidden: true } }, synced, ids());
    expect(out.done).toBe('account-hidden');
    expect(fold(synced, out.log).entities.get('Payee/Transfer:VISA')?.enabled).toBe(false);
    const undone = toggle(out.log, out.entry, synced, ids())!;
    const e = fold(synced, undone.log).entities;
    expect(e.get('VISA')?.hidden).toBe(false);
    expect(e.get('Payee/Transfer:VISA')?.enabled).toBe(true);
  });

  it('refuses another account’s name but lets a name change case, and records nothing unchanged', () => {
    expect(record(emptyLog(), { editAccount: 'VISA', set: { name: 'checking' } }, synced, ids()).done).toBe(
      'account-name-taken',
    );
    expect(record(emptyLog(), { editAccount: 'VISA', set: { name: 'a`b' } }, synced, ids()).done).toBeNull();
    expect(record(emptyLog(), { editAccount: 'VISA', set: { name: 'VISA' } }, synced, ids()).done).toBe(
      'account-saved',
    );
    expect(record(emptyLog(), { editAccount: 'VISA', set: { name: 'Visa', hidden: false } }, synced, ids()).entry).toBe(
      '',
    );
  });

  it('switches it off budget, writing only that', () => {
    const out = record(emptyLog(), { editAccount: 'VISA', set: { onBudget: false } }, synced, ids());
    expect(out.done).toBe('account-saved');
    expect([...fold(synced, out.log).changed.keys()]).toEqual(['VISA']);
    expect(fold(synced, out.log).entities.get('VISA')?.onBudget).toBe(false);
  });
});

describe('deleting an account', () => {
  const tx = { entityType: 'transaction', entityId: 'T1', accountId: 'VISA', date: '2026-01-01', amount: -5 } as Entity;

  it('deletes it and its transfer payee, as desktop does, keeping its debt category, and can’t be undone once done', () => {
    const out = record(emptyLog(), { deleteAccount: 'VISA' }, synced, ids());
    expect(out.done).toBe('account-deleted');
    const e = fold(synced, out.log).entities;
    expect(e.get('VISA')?.isTombstone).toBe(true);
    expect(e.get('Payee/Transfer:VISA')?.isTombstone).toBe(true);
    expect(e.get(DEBT)?.isTombstone).toBeFalsy();
    const sent = new Map(e);
    expect(toggle({ ...out.log, steps: [] }, out.entry, sent, ids())?.refused).toBe(true);
  });

  it('refuses an account with transactions, or with a scheduled transfer to it', () => {
    expect(record(emptyLog(), { deleteAccount: 'VISA' }, new Map([...synced, ['T1', tx]]), ids()).done).toBe(
      'account-in-use',
    );
    const scheduled = {
      entityType: 'scheduledTransaction',
      entityId: 'S1',
      accountId: 'CHK',
      targetAccountId: 'VISA',
    } as Entity;
    expect(record(emptyLog(), { deleteAccount: 'VISA' }, new Map([...synced, ['S1', scheduled]]), ids()).done).toBe(
      'account-in-use',
    );
    expect(
      record(emptyLog(), { deleteAccount: 'VISA' }, new Map([...synced, ['T1', { ...tx, isTombstone: true }]]), ids())
        .done,
    ).toBe('account-deleted');
  });
});

describe('moving an account', () => {
  const index = (log: ReturnType<typeof record>['log'], id: string) =>
    fold(synced, log).entities.get(id)?.sortableIndex;

  it('takes the index desktop gives it between its new neighbours, at the top or at the end', () => {
    const top = record(emptyLog(), { moveAccount: 'VISA', before: 'CHK' }, synced, ids());
    expect(top.done).toBe('account-moved');
    expect(index(top.log, 'VISA')).toBe(-1073741824);
    expect(index(record(emptyLog(), { moveAccount: 'CHK', before: null }, synced, ids()).log, 'CHK')).toBe(1610612735);
  });

  it('changes nothing where it already is, and leaves a full gap to desktop', () => {
    expect(record(emptyLog(), { moveAccount: 'VISA', before: null }, synced, ids()).entry).toBe('');
    const tight = new Map(synced);
    tight.set('VISA', { ...synced.get('VISA')!, sortableIndex: 1 } as Entity);
    tight.set('MC', { entityType: 'account', entityId: 'MC', accountName: 'MC', sortableIndex: 2 } as Entity);
    expect(record(emptyLog(), { moveAccount: 'MC', before: 'VISA' }, tight, ids()).done).toBe('reorder-on-desktop');
  });
});
