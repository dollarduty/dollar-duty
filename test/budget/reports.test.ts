// Desktop's reports (src/engine/budget/reports/reports.ts), against what its data providers show and ExporterCSV.exportReport
// writes for the same budget.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import {
  buildReport,
  exportReport,
  NO_PAYEE,
  type ReportFilter,
  type ReportKind,
  reportChoices,
} from '../../src/engine/budget/reports/reports';
import { HIDDEN_MASTER, UNCATEGORIZED } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';
import { reportTakeaway } from '../../src/engine/words/reports';

const tx = (e: Partial<Entity> & { entityId: string }): Entity =>
  ({ entityType: 'transaction', accountId: 'ACC', cleared: 'Uncleared', accepted: true, ...e }) as Entity;

const budget = (): Map<string, Entity> =>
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
        onBudget: false,
        sortableIndex: 2,
      },
      {
        entityType: 'masterCategory',
        entityId: HIDDEN_MASTER,
        name: 'Hidden Categories',
        type: 'OUTFLOW',
        sortableIndex: -1073741824,
      },
      {
        entityType: 'masterCategory',
        entityId: 'EVERYDAY',
        name: 'Everyday',
        type: 'OUTFLOW',
        sortableIndex: 1879048191,
      },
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
        entityId: 'GAS',
        name: 'Fuel',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 2,
      },
      {
        entityType: 'category',
        entityId: 'OLD',
        name: 'Everyday ` Old ` EVERYDAY',
        type: 'OUTFLOW',
        masterCategoryId: HIDDEN_MASTER,
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      tx({ entityId: 'S1', date: '2026-09-05', amount: -20, payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx({ entityId: 'O1', date: '2026-10-02', amount: -40.5, payeeId: 'SHOP', categoryId: 'FOOD' }),
      // A refund counts against the spending.
      tx({ entityId: 'O2', date: '2026-10-03', amount: 5, payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx({
        entityId: 'O3',
        date: '2026-10-09',
        amount: -100,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'O3_0', amount: -70, categoryId: 'FOOD' },
          { entityType: 'subTransaction', entityId: 'O3_1', amount: -30, categoryId: 'GAS' },
        ],
      }),
      tx({
        entityId: 'O4',
        date: '2026-10-01',
        amount: 2000,
        payeeId: 'BOSS',
        categoryId: 'Category/__ImmediateIncome__',
      }),
      tx({ entityId: 'O5', date: '2026-10-04', amount: -10, categoryId: 'OLD' }),
      tx({ entityId: 'O6', date: '2026-10-05', amount: -7, payeeId: 'SHOP' }),
      // Money moved to an off-budget account is spent; the off-budget account's own transactions never are.
      tx({
        entityId: 'O7',
        date: '2026-10-10',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: 'GAS',
        transferTransactionId: 'O7_T',
      }),
      tx({
        entityId: 'O7_T',
        accountId: 'SAV',
        date: '2026-10-10',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        transferTransactionId: 'O7',
      }),
      tx({ entityId: 'SAV0', accountId: 'SAV', date: '2026-09-01', amount: 1000 }),
      { entityType: 'monthlyBudget', entityId: 'MB/2026-09', month: '2026-09-01' },
      { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
    ].map((e) => [e.entityId, e as Entity]),
  );

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-09', to: '2026-10', accounts: null, categories: null, payees: null };
const csv = (kind: ReportKind, filter: ReportFilter = ALL) => {
  const synced = budget();
  return exportReport(buildReport(synced, emptyLog(), kind, filter, TODAY), 'Home', synced, emptyLog());
};
const lines = (kind: ReportKind, filter?: ReportFilter) => csv(kind, filter).text.replace('﻿', '').trimEnd().split('\n');

describe('choices', () => {
  it('covers a year ago to next month, opening on this year, as createMonthNameList does', () => {
    const c = reportChoices(budget(), emptyLog(), TODAY);
    expect(c.months[0]).toBe('2025-10');
    expect(c.months.at(-1)).toBe('2026-11');
    expect([c.from, c.to]).toEqual(['2026-01', '2026-11']);
    expect(c.groups.map((g) => g.name)).toEqual(['Hidden Categories', 'Uncategorized Transactions', 'Everyday']);
    expect(c.groups[0].categories).toEqual([{ id: 'OLD', name: 'Old' }]);
    expect(c.payees[0]).toEqual({ id: NO_PAYEE, name: '[No Payee]' });
    expect(c.accounts.map((a) => [a.name, a.onBudget])).toEqual([
      ['Bank', true],
      ['Savings', false],
    ]);
  });
});

describe('export', () => {
  it('names the file as desktop does', () => {
    expect(csv('spending-by-category').name).toBe("Home-Report-Spending By Category Sep '26 to Oct '26.csv");
    expect(csv('spending-by-category').text.startsWith('﻿"Master Category"')).toBe(true);
  });

  it('Spending By Category: each category under its master, Uncategorized and Hidden as rows of their own', () => {
    expect(lines('spending-by-category')).toEqual([
      `"Master Category","Category","Sep '26","Oct '26","Average","Total"`,
      `"Uncategorized Transactions","Uncategorized Transactions",$0.00,$7.00,$3.50,$7.00`,
      `"Everyday","Groceries",$20.00,$105.50,$62.75,$125.50`,
      `"Everyday","Fuel",$0.00,$80.00,$40.00,$80.00`,
      `"Hidden Categories","Hidden Categories",$0.00,$10.00,$5.00,$10.00`,
      `"TOTAL","TOTAL",$20.00,$202.50,$111.25,$222.50`,
    ]);
  });

  it('Spending By Payee: no payee first, then the most spent', () => {
    expect(lines('spending-by-payee')).toEqual([
      `"Payee","Sep '26","Oct '26","Average","Total"`,
      `"[No Payee]",$0.00,$10.00,$5.00,$10.00`,
      `"Shop",$20.00,$142.50,$81.25,$162.50`,
      `"Transfer : Savings",$0.00,$50.00,$25.00,$50.00`,
      `"TOTAL",$20.00,$202.50,$111.25,$222.50`,
    ]);
  });

  it('Spending Trends: the masters in their order, each with its categories', () => {
    expect(lines('spending-trends')).toEqual([
      `"Master Category","Category","Sep '26","Oct '26","Average","Total"`,
      `"Hidden Categories","Hidden Categories",$0.00,$10.00,$5.00,$10.00`,
      `"Hidden Categories","Everyday \` Old \` EVERYDAY",$0.00,$10.00,$5.00,$10.00`,
      `"Uncategorized Transactions","Uncategorized Transactions",$0.00,$7.00,$3.50,$7.00`,
      `"Everyday","Everyday",$20.00,$185.50,$102.75,$205.50`,
      `"Everyday","Groceries",$20.00,$105.50,$62.75,$125.50`,
      `"Everyday","Fuel",$0.00,$80.00,$40.00,$80.00`,
      `"TOTAL","TOTAL",$20.00,$202.50,$111.25,$222.50`,
    ]);
  });

  it('Income v. Expense: income by payee, expenses by category, and the net', () => {
    expect(lines('income-expense')).toEqual([
      `"Category","Sep '26","Oct '26","Average","Total","__SPACER__"`,
      `"Income",,,,,`,
      `"All Income Sources",,,,,`,
      `"Employer",$0.00,$2000.00,$1000.00,$2000.00,`,
      `"Total All Income Sources",$0.00,$2000.00,$1000.00,$2000.00,`,
      `"Total Income",$0.00,$2000.00,$1000.00,$2000.00,`,
      `"Expenses",,,,,`,
      `"Uncategorized Transactions",$0.00,-$7.00,-$3.50,-$7.00,`,
      `"Everyday",,,,,`,
      `"Groceries",-$20.00,-$105.50,-$62.75,-$125.50,`,
      `"Fuel",$0.00,-$80.00,-$40.00,-$80.00,`,
      `"Total Everyday",-$20.00,-$185.50,-$102.75,-$205.50,`,
      `"Hidden Categories",$0.00,-$10.00,-$5.00,-$10.00,`,
      `"Total Expenses",-$20.00,-$202.50,-$111.25,-$222.50,`,
      `"Net Income",-$20.00,$1797.50,$888.75,$1777.50,`,
    ]);
  });

  it('Net Worth: each account at the end of each month, off-budget ones too', () => {
    expect(lines('net-worth')).toEqual([
      `"Account","Sep '26","Oct '26"`,
      `"Bank",-$20.00,$1777.50`,
      `"Savings",$1000.00,$1050.00`,
      `"Net Worth",$980.00,$2827.50`,
    ]);
    const report = buildReport(budget(), emptyLog(), 'net-worth', ALL, TODAY);
    expect(report.assets).toEqual([1000, 2827.5]);
    expect(report.liabilities).toEqual([20, 0]);
  });
});

describe('filters', () => {
  it('narrows by payee, category and account', () => {
    expect(lines('spending-by-payee', { ...ALL, payees: [NO_PAYEE] }).slice(1)).toEqual([
      `"[No Payee]",$0.00,$10.00,$5.00,$10.00`,
      `"TOTAL",$0.00,$10.00,$5.00,$10.00`,
    ]);
    // A split counts by its lines: only the Fuel line of the split is left.
    expect(lines('spending-by-category', { ...ALL, categories: ['GAS'] }).slice(1)).toEqual([
      `"Everyday","Fuel",$0.00,$80.00,$40.00,$80.00`,
      `"TOTAL","TOTAL",$0.00,$80.00,$40.00,$80.00`,
    ]);
    expect(lines('spending-by-category', { ...ALL, categories: [UNCATEGORIZED] }).slice(1, 2)).toEqual([
      `"Uncategorized Transactions","Uncategorized Transactions",$0.00,$7.00,$3.50,$7.00`,
    ]);
    expect(lines('net-worth', { ...ALL, accounts: ['SAV'] }).slice(1)).toEqual([
      `"Savings",$1000.00,$1050.00`,
      `"Net Worth",$1000.00,$1050.00`,
    ]);
  });

  it('shows only the months chosen', () => {
    expect(lines('spending-by-payee', { ...ALL, from: '2026-10' })[0]).toBe(`"Payee","Oct '26","Average","Total"`);
  });
});

// The Reports list's sentence under each report (YNAB's iPhone app heads its report cards so), read off the report's
// own rows: Spending Trends' TOTAL Sep $20.00, Oct $202.50; Income v. Expense's Net Income average $888.75; Net Worth
// $980.00 then $2827.50 (the figures the CSVs above pin).
describe('takeaways', () => {
  const said = (kind: ReportKind, today = TODAY) =>
    reportTakeaway(
      buildReport(budget(), emptyLog(), kind, ALL, TODAY),
      today,
      (m) => ({ '2026-09': 'September', '2026-10': 'October' })[m] ?? m,
    )
      ?.map((p) => (typeof p === 'string' ? p : `[${p.amount}]`))
      .join('');
  it('compares the last whole month of spending with the one before', () => {
    expect(said('spending-trends', '2026-11-02')).toBe('You spent [202.5] in October, [182.5] more than September.');
    // October under way: September is the last whole month, and nothing comes before it in the report.
    expect(said('spending-trends')).toBe('You spent [20] in September.');
  });
  it('says whether, on average, more comes in than goes out', () => {
    expect(said('income-expense')).toBe('On average, you make [888.75] a month more than you spend.');
  });
  it('says where net worth stands and how far it moved since the first month', () => {
    expect(said('net-worth')).toBe('Your net worth is [2827.5], up [1847.5] since September.');
  });
  it('has nothing to say for the other reports', () => {
    expect(said('spending-by-category')).toBeUndefined();
  });
});
