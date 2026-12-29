// The reports' months on new YNAB's rules (All Dates: the first month with data to this one, with
// none of YNAB 4's padding), and Income Breakdown agreeing with the other reports about a balance adjustment.
import { describe, expect, it } from 'vitest';
import { incomeBreakdown } from '../../src/engine/budget/charts/income-breakdown';
import { reportPresets } from '../../src/engine/budget/reports/date-presets';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { spendingBreakdown, worth } from '../../src/engine/budget/reports/reflect';
import { buildReport, type ReportKind, reportChoices } from '../../src/engine/budget/reports/reports';
import type { Rules } from '../../src/engine/core/math';
import { categoryBudgetId } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';

const TODAY = '2026-10-26';
const tx = (entityId: string, date: string, amount: number, extra: Record<string, unknown> = {}) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'ACC',
  date,
  amount,
  cleared: 'Cleared',
  accepted: true,
  ...extra,
});
const spend = (id: string, date: string, amount: number) =>
  tx(id, date, amount, { payeeId: 'SHOP', categoryId: 'FOOD' });
const map = (list: object[]) => new Map((list as Entity[]).map((e) => [e.entityId, e]));
const base = [
  { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
  {
    entityType: 'account',
    entityId: 'ACC',
    accountName: 'Bank',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 1,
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
  { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
  { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
  { entityType: 'payee', entityId: 'ADJ', name: 'Balance Adjustment', enabled: true },
];
// July to October, nothing in August, and money assigned in December.
const budget = () =>
  map([
    ...base,
    tx('I1', '2026-07-01', 1000, { payeeId: 'BOSS', categoryId: 'Category/__ImmediateIncome__' }),
    spend('S1', '2026-07-05', -100),
    spend('S2', '2026-09-05', -60),
    spend('S3', '2026-10-05', -40),
    tx('A1', '2026-10-09', -12.5, { payeeId: 'ADJ', categoryId: 'Category/__ImmediateIncome__' }),
    { entityType: 'monthlyBudget', entityId: 'MB/2026-12', month: '2026-12-01' },
    {
      entityType: 'monthlyCategoryBudget',
      entityId: categoryBudgetId('2026-12', 'FOOD'),
      categoryId: 'FOOD',
      budgeted: 50,
    },
  ]);

const choices = (rules?: Rules, m = budget()) => reportChoices(m, emptyLog(), TODAY, rules);
const report = (kind: ReportKind, rules?: Rules) => {
  const c = choices(rules);
  return buildReport(
    budget(),
    emptyLog(),
    kind,
    { from: c.months[0], to: c.months.at(-1) as string, accounts: null, categories: null, payees: null },
    TODAY,
    rules,
  );
};

describe('the months on nYNAB’s rules', () => {
  it('are the months from the first with data to this one', () => {
    expect(choices('nynab').months).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
  });
  it('are what the averages and Net Worth’s change are counted over', () => {
    expect(report('spending-by-category', 'nynab').rows.find((r) => r.kind === 'total')?.average).toBe(50);
    const net = worth(report('net-worth', 'nynab'));
    expect([net.length, net[0].net, net.at(-1)?.net]).toEqual([4, 900, 787.5]);
  });
  it('bound the quick choices, a span that starts after the data included', () => {
    const preset = (label: string, today = TODAY) => {
      const p = reportPresets(choices('nynab').months, today).find((x) => x.label === label);
      return [p?.from, p?.to];
    };
    expect(preset('This Year')).toEqual(['2026-07', '2026-10']);
    expect(preset('Latest 12 Months')).toEqual(['2026-07', '2026-10']);
    expect(preset('Year to Date', '2027-03-01')).toEqual(['2026-10', '2026-10']);
  });
  it('are this month alone for an empty budget', () => {
    expect(choices('nynab', map(base)).months).toEqual(['2026-10']);
  });
});

describe('YNAB4’s rules', () => {
  it('keep a year ago to the last month with data, as createMonthNameList does', () => {
    for (const rules of [undefined, 'ynab4'] as const) {
      const { months } = choices(rules);
      expect([months[0], months.at(-1), months.length]).toEqual(['2025-10', '2026-12', 15]);
    }
  });
});

describe('a balance adjustment in Income Breakdown', () => {
  it('is not spending on nYNAB’s rules: Spending is Spending Breakdown’s, and it comes off Income', () => {
    const graph = incomeBreakdown(report('income-expense', 'nynab'));
    expect(graph.totalExpense).toBe(spendingBreakdown(report('spending-by-category', 'nynab')).total);
    expect([graph.totalIncome, graph.totalExpense, graph.net]).toEqual([987.5, 200, 787.5]);
    const into = graph.links.filter((l) => l.target === 'budget').reduce((s, l) => s + l.value, 0);
    const out = graph.links.filter((l) => l.source === 'budget').reduce((s, l) => s + l.value, 0);
    expect(into).toBe(out);
  });
  it('stays on the spending side on YNAB4’s rules', () => {
    const graph = incomeBreakdown(report('income-expense', 'ynab4'));
    expect([graph.totalIncome, graph.totalExpense, graph.net]).toEqual([1000, 212.5, 787.5]);
  });
});
