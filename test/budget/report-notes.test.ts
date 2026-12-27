// The reports keep YNAB 4's numbers, and say where two of them come from: money moved to tracking accounts counts as
// spending, and money coming in with no category sits under Expenses (Uncategorized). The notes are read alongside the
// report; its rows, and so its export, are what they were.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, exportReport, type ReportFilter, type ReportKind } from '../../src/engine/budget/reports/reports';
import { reportNotes } from '../../src/engine/words/reports';
import type { Entity } from '../../src/engine/sync';

const tx = (e: Partial<Entity> & { entityId: string }): Entity =>
  ({ entityType: 'transaction', accountId: 'CHK', cleared: 'Uncleared', accepted: true, ...e }) as Entity;

const budget = (): Map<string, Entity> =>
  new Map(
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
      {
        entityType: 'account',
        entityId: 'INV',
        accountName: 'Brokerage',
        accountType: 'InvestmentAccount',
        onBudget: false,
        sortableIndex: 3,
      },
      {
        entityType: 'account',
        entityId: 'LOAN',
        accountName: 'Car Loan',
        accountType: 'OtherLiability',
        onBudget: false,
        sortableIndex: 4,
      },
      { entityType: 'masterCategory', entityId: 'EVERYDAY', name: 'Everyday', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Groceries',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'INVEST',
        name: 'Investing',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 2,
      },
      {
        entityType: 'category',
        entityId: 'CAR',
        name: 'Car Payment',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 3,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'BANK', name: 'Bank', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      tx({ entityId: 'T1', date: '2026-10-02', amount: -40, payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx({
        entityId: 'T2',
        date: '2026-10-01',
        amount: 2000,
        payeeId: 'BOSS',
        categoryId: 'Category/__ImmediateIncome__',
      }),
      // To tracking accounts: spending in YNAB 4's reports.
      tx({
        entityId: 'T3',
        date: '2026-10-10',
        amount: -500,
        payeeId: 'Payee/Transfer:INV',
        categoryId: 'INVEST',
        transferTransactionId: 'T3_T',
      }),
      tx({
        entityId: 'T3_T',
        accountId: 'INV',
        date: '2026-10-10',
        amount: 500,
        payeeId: 'Payee/Transfer:CHK',
        transferTransactionId: 'T3',
      }),
      tx({
        entityId: 'T4',
        date: '2026-10-15',
        amount: -300,
        payeeId: 'Payee/Transfer:LOAN',
        categoryId: 'CAR',
        transferTransactionId: 'T4_T',
      }),
      tx({
        entityId: 'T4_T',
        accountId: 'LOAN',
        date: '2026-10-15',
        amount: 300,
        payeeId: 'Payee/Transfer:CHK',
        transferTransactionId: 'T4',
      }),
      // Between budget accounts: never spending.
      tx({
        entityId: 'T5',
        date: '2026-10-16',
        amount: -100,
        payeeId: 'Payee/Transfer:SAV',
        transferTransactionId: 'T5_T',
      }),
      tx({
        entityId: 'T5_T',
        accountId: 'SAV',
        date: '2026-10-16',
        amount: 100,
        payeeId: 'Payee/Transfer:CHK',
        transferTransactionId: 'T5',
      }),
      // Interest with no category: under Expenses, as Uncategorized.
      tx({ entityId: 'T6', date: '2026-10-31', amount: 3.25, payeeId: 'BANK' }),
      { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
    ].map((e) => [e.entityId, e as Entity]),
  );

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-10', to: '2026-10', accounts: null, categories: null, payees: null };
const report = (kind: ReportKind, filter = ALL) => buildReport(budget(), emptyLog(), kind, filter, TODAY);
const text = (parts: ReturnType<typeof reportNotes>[number]) =>
  parts.map((p: string | { amount: number }) => (typeof p === 'string' ? p : `[${p.amount}]`)).join('');

describe('money moved to tracking accounts', () => {
  it('is named, by account, in each spending report and Income v. Expense', () => {
    for (const kind of ['spending-by-category', 'spending-by-payee', 'spending-trends', 'income-expense'] as const) {
      expect(report(kind).tracking, kind).toEqual([
        { accountId: 'INV', name: 'Brokerage', total: 500 },
        { accountId: 'LOAN', name: 'Car Loan', total: 300 },
      ]);
    }
    expect(report('net-worth').tracking).toBeUndefined();
  });

  it('follows the filters', () => {
    expect(report('spending-by-category', { ...ALL, categories: ['CAR'] }).tracking).toEqual([
      { accountId: 'LOAN', name: 'Car Loan', total: 300 },
    ]);
    expect(report('spending-by-category', { ...ALL, categories: ['FOOD'] }).tracking).toBeUndefined();
  });

  it('reads as one sentence, each amount apart from the words', () => {
    expect(reportNotes(report('spending-by-category')).map(text)).toEqual([
      'Includes [800] moved to tracking accounts: Brokerage [500] · Car Loan [300].',
    ]);
  });
});

describe('money coming in with no category', () => {
  it('is named in Income v. Expense', () => {
    expect(report('income-expense').uncategorizedIn).toBe(3.25);
    expect(report('spending-by-category').uncategorizedIn).toBeUndefined();
    expect(reportNotes(report('income-expense')).map(text)).toEqual([
      'Includes [800] moved to tracking accounts: Brokerage [500] · Car Loan [300].',
      'Uncategorized includes [3.25] of money coming in. Categorize it as income to count it as income.',
    ]);
  });
});

describe('the export', () => {
  it('is what it was before the notes', () => {
    const synced = budget();
    const out = (kind: ReportKind) =>
      exportReport(buildReport(synced, emptyLog(), kind, ALL, TODAY), 'Home', synced, emptyLog()).text;
    expect(out('spending-by-category')).toBe(EXPORTED_CATEGORY);
    expect(out('income-expense')).toBe(EXPORTED_INCOME);
  });
});

// What the export wrote before the notes were added (captured 2026-11-19).
const EXPORTED_CATEGORY =
  '\ufeff"Master Category","Category","Oct \'26","Average","Total"\n"Uncategorized Transactions","Uncategorized Transactions",-$3.25,-$3.25,-$3.25\n"Everyday","Groceries",$40.00,$40.00,$40.00\n"Everyday","Investing",$500.00,$500.00,$500.00\n"Everyday","Car Payment",$300.00,$300.00,$300.00\n"TOTAL","TOTAL",$836.75,$836.75,$836.75\n';
const EXPORTED_INCOME =
  '\ufeff"Category","Oct \'26","Average","Total","__SPACER__"\n"Income",,,,\n"All Income Sources",,,,\n"Employer",$2000.00,$2000.00,$2000.00,\n"Total All Income Sources",$2000.00,$2000.00,$2000.00,\n"Total Income",$2000.00,$2000.00,$2000.00,\n"Expenses",,,,\n"Uncategorized Transactions",$3.25,$3.25,$3.25,\n"Everyday",,,,\n"Groceries",-$40.00,-$40.00,-$40.00,\n"Investing",-$500.00,-$500.00,-$500.00,\n"Car Payment",-$300.00,-$300.00,-$300.00,\n"Total Everyday",-$840.00,-$840.00,-$840.00,\n"Total Expenses",-$836.75,-$836.75,-$836.75,\n"Net Income",$1163.25,$1163.25,$1163.25,\n';
