// Import from Bank against what SimpleFIN's own server sends: its public developer demo (demo:demo at
// beta-bridge.simplefin.org), saved 2026-11-27 as test/fixtures/simplefin/demo-accounts.json. Its accounts reuse one
// another's transaction ids, as SimpleFIN allows (an id is unique within its account only), so a pull into one account
// must never count the other's as already imported; a second pull brings in nothing; the amounts land to the cent.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { record } from '../../src/engine/budget/changes/record';
import { bankFileAccount } from '../../src/engine/bank/file-account';
import { type BankAccount, fetchAccounts } from '../../src/engine/bank/simplefin';
import { defaultChoices, importPlan } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const answer = readFileSync(join(__dirname, '../fixtures/simplefin/demo-accounts.json'), 'utf8');
const set = await fetchAccounts('https://user:pass@bridge.example.org/simplefin', {}, async () => ({
  ok: true,
  status: 200,
  text: async () => answer,
}));
const account = (id: string) => {
  const a = set.accounts.find((x) => x.id === id);
  if (!a) throw new Error(`no ${id}`);
  return a;
};
const checking = account('Demo Checking');
const savings = account('Demo Savings');

const budget = () =>
  new Map<string, Entity>(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'CHK',
        accountName: 'Checking',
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
      { entityType: 'payee', entityId: 'SB', name: 'Starting Balance', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'O1',
        accountId: 'CHK',
        date: '2026-01-01',
        amount: 1000,
        payeeId: 'SB',
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'O2',
        accountId: 'SAV',
        date: '2026-01-01',
        amount: 1000,
        payeeId: 'SB',
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

let n = 0;
const ids = (): Ids => ({ entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 });
const plan = (a: BankAccount, to: string) => {
  const f = bankFileAccount(a);
  return importPlan(f.account, f.kind, defaultChoices(f.account, 'MDY'), to, 'en_US', 2)!;
};
const cents = (n: number) => Math.round(n * 100);

describe('a pull from SimpleFIN’s demo server', () => {
  it('reads every account, the empty one too, with no errors', () => {
    expect(set.errors).toEqual([]);
    expect(set.accounts.map((a) => [a.id, a.transactions.length])).toEqual([
      ['Demo Savings', 58],
      ['Demo Checking', 58],
      ['Demo Empty Account', 0],
    ]);
    expect(checking.transactions.map((t) => t.id)).toEqual(savings.transactions.map((t) => t.id));
  });

  it('lands every transaction in each account, ids shared or not, and a second pull brings in nothing', () => {
    const synced = budget();
    let log: Log = emptyLog();
    const pull = (a: BankAccount, to: string) => {
      const out = record(log, { import: plan(a, to) }, synced, ids());
      log = out.log;
      return out.imported;
    };
    expect(pull(checking, 'CHK')).toMatchObject({ imported: 58, already: 0 });
    expect(pull(savings, 'SAV')).toMatchObject({ imported: 58, already: 0 });
    expect(pull(checking, 'CHK')).toMatchObject({ imported: 0, already: 58 });
    expect(pull(savings, 'SAV')).toMatchObject({ imported: 0, already: 58 });
    const rows = [...fold(synced, log).entities.values()].filter(
      (e) => e.entityType === 'transaction' && !e.isTombstone && e.source === 'Imported',
    );
    const total = (acc: string) =>
      rows.filter((e) => e.accountId === acc).reduce((s, e) => s + cents(Number(e.amount)), 0);
    const bank = (a: BankAccount) => a.transactions.reduce((s, t) => s + cents(Number(t.amount)), 0);
    expect(total('CHK')).toBe(bank(checking));
    expect(total('SAV')).toBe(bank(savings));
    expect(rows.every((e) => e.accepted === false)).toBe(true);
  });
});
