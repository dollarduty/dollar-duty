// Import from Bank through `{ import }` (docs/bank-import.md): a SimpleFIN pull lands as an imported file does
// (unapproved, matched with the one entered by hand, desktop's YNABIDs), and a repeat pull, however its window
// overlaps the last, brings in only what is new, even a second same-amount charge on a day already pulled.
import { describe, expect, it } from 'vitest';
import { importCounts } from '../../src/engine/budget/changes/importing';
import { emptyLog, fold, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { previewImport } from '../../src/engine/budget/changes/matching';
import { record } from '../../src/engine/budget/changes/record';
import { bankFileAccount } from '../../src/engine/bank/file-account';
import type { BankAccount } from '../../src/engine/bank/simplefin';
import { defaultChoices, importPlan, importRows } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const base = (start = '2026-10-01'): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Checking',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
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
      { entityType: 'payee', entityId: 'SB', name: 'Starting Balance', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'OPEN',
        accountId: 'ACC',
        date: start,
        amount: 1000,
        payeeId: 'SB',
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'HAND',
        accountId: 'ACC',
        date: '2026-10-05',
        amount: -700,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
        cleared: 'Uncleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

let n = 0;
const ids = (): Ids => ({ entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 });
const at = (day: string) => Date.parse(`${day}T12:00:00Z`) / 1000;
const entities = (synced: Map<string, Entity>, log: Log) => fold(synced, log).entities;

const bank = (transactions: BankAccount['transactions']): BankAccount => ({
  id: 'ACT-1',
  name: 'Checking',
  org: 'Example Bank',
  currency: 'USD',
  transactions,
});
const plan = (a: BankAccount, include?: boolean) => {
  const f = bankFileAccount(a);
  const choices = defaultChoices(f.account, 'MDY');
  return importPlan(
    f.account,
    f.kind,
    include === undefined ? choices : { ...choices, includeBeforeStart: include },
    'ACC',
    'en_US',
    2,
  )!;
};

const RENT = { id: 'r1', posted: at('2026-10-06'), amount: '-700.00', description: 'ACH LANDLORD LLC' };
const SHOP = { id: 's1', posted: at('2026-10-08'), amount: '-42.10', description: 'CORNER SHOP', payee: 'Corner Shop' };
const PAY = { id: 'p1', posted: at('2026-10-09'), amount: '2500.00', description: 'PAYROLL' };

describe('a first pull', () => {
  it('lands unapproved, with desktop YNABIDs and the bank id, matching the one entered by hand', () => {
    const synced = base();
    const out = record(emptyLog(), { import: plan(bank([RENT, SHOP, PAY])) }, synced, ids());
    expect(out.done).toBe('transactions-imported');
    expect(out.imported).toMatchObject({ imported: 3, matched: 1, already: 0 });
    const e = entities(synced, out.log);
    expect(e.get('Transaction/YNAB:-42.10:2026-10-08:1')).toMatchObject({
      source: 'Imported',
      accepted: false,
      cleared: 'Cleared',
      FITID: 'SimpleFIN:s1',
      YNABID: 'YNAB:-42.10:2026-10-08:1',
      importedPayee: 'Corner Shop',
      memo: 'CORNER SHOP',
      amount: -42.1,
    });
    expect(e.get('Transaction/YNAB:-700.00:2026-10-06:1')).toMatchObject({
      FITID: 'SimpleFIN:r1',
      payeeId: 'LANDLORD',
      categoryId: 'RENT',
      accepted: false,
      date: '2026-10-05',
    });
    expect(e.get('HAND')?.isTombstone).toBe(true);
  });

  it('leaves out what is dated before the account start by default, so the starting balance stays as it is', () => {
    const synced = base();
    const EARLY = { id: 'e1', posted: at('2026-09-20'), amount: '-5.00', description: 'EARLY' };
    const p = plan(bank([EARLY, SHOP]));
    expect(p.includeBeforeStart).toBe(false);
    const out = record(emptyLog(), { import: p }, synced, ids());
    expect(out.imported).toMatchObject({ imported: 1, beforeStart: 1 });
    expect(entities(synced, out.log).get('OPEN')).toMatchObject({ amount: 1000, date: '2026-10-01' });
  });
});

describe('a repeat pull', () => {
  it('imports nothing again from the same transactions', () => {
    const synced = base();
    const first = record(emptyLog(), { import: plan(bank([RENT, SHOP, PAY])) }, synced, ids());
    const again = record(first.log, { import: plan(bank([RENT, SHOP, PAY])) }, synced, ids());
    expect(again.done).toBe('nothing-imported');
    expect(again.imported).toMatchObject({ imported: 0, already: 3 });
  });

  it('with an overlapping window brings in only the new ones', () => {
    const synced = base();
    const first = record(emptyLog(), { import: plan(bank([RENT, SHOP])) }, synced, ids());
    const NEW = { id: 'n1', posted: at('2026-10-12'), amount: '-15.00', description: 'BOOKS' };
    const p = previewImport(synced, first.log, plan(bank([SHOP, PAY, NEW])))!;
    expect(p.rows.map((r) => [r.row.fitId, r.outcome.kind])).toEqual([
      ['SimpleFIN:s1', 'already'],
      ['SimpleFIN:p1', 'new'],
      ['SimpleFIN:n1', 'new'],
    ]);
  });

  it('keeps a second same-amount charge on a day already pulled, numbering it after the first', () => {
    const synced = base();
    const first = record(emptyLog(), { import: plan(bank([SHOP])) }, synced, ids());
    // The second charge sorts before the first ('s0' < 's1'), so within the pull it would take YNABID :1.
    const SECOND = { ...SHOP, id: 's0' };
    expect(
      importRows(
        bankFileAccount(bank([SECOND, SHOP])).account,
        'ofx',
        defaultChoices(bankFileAccount(bank([SHOP])).account, 'MDY'),
        'en_US',
        2,
      )?.[0].ynabId,
    ).toBe('YNAB:-42.10:2026-10-08:1');
    const again = record(first.log, { import: plan(bank([SECOND, SHOP])) }, synced, ids());
    expect(again.imported).toMatchObject({ imported: 1, already: 1 });
    const e = entities(synced, again.log);
    const shops = [...e.values()].filter((x) => x.entityType === 'transaction' && !x.isTombstone && x.amount === -42.1);
    expect(shops.map((x) => [x.FITID, x.YNABID]).sort()).toEqual([
      ['SimpleFIN:s0', 'YNAB:-42.10:2026-10-08:2'],
      ['SimpleFIN:s1', 'YNAB:-42.10:2026-10-08:1'],
    ]);
    // And a third pull of both leaves both alone.
    expect(record(again.log, { import: plan(bank([SECOND, SHOP])) }, synced, ids()).imported).toMatchObject({
      imported: 0,
      already: 2,
    });
  });

  it('leaves a transaction alone when the bank later moves its posted day', () => {
    const synced = base();
    const first = record(emptyLog(), { import: plan(bank([SHOP])) }, synced, ids());
    const moved = record(first.log, { import: plan(bank([{ ...SHOP, posted: at('2026-10-09') }])) }, synced, ids());
    expect(moved.imported).toMatchObject({ imported: 0, already: 1 });
  });

  it('leaves alone what a file imported on desktop already brought in (same YNABID, no bank id of ours)', () => {
    const synced = base();
    synced.set('FROMFILE', {
      entityType: 'transaction',
      entityId: 'FROMFILE',
      accountId: 'ACC',
      date: '2026-10-08',
      amount: -42.1,
      source: 'Imported',
      YNABID: 'YNAB:-42.10:2026-10-08:1',
      FITID: 'OFX-998',
      accepted: true,
      cleared: 'Cleared',
    } as Entity);
    const p = previewImport(synced, emptyLog(), plan(bank([SHOP])))!;
    expect(importCounts(p)).toMatchObject({ imported: 0, already: 1 });
  });

  it('still knows a pulled transaction once it is approved, and once matched', () => {
    const synced = base();
    const first = record(emptyLog(), { import: plan(bank([RENT, SHOP])) }, synced, ids());
    const approved = record(first.log, { approve: 'Transaction/YNAB:-42.10:2026-10-08:1' }, synced, ids());
    const matched = record(approved.log, { approve: 'Transaction/YNAB:-700.00:2026-10-06:1' }, synced, ids());
    expect(record(matched.log, { import: plan(bank([RENT, SHOP])) }, synced, ids()).imported).toMatchObject({
      imported: 0,
      already: 2,
    });
  });
});
