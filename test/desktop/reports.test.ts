// The Reports page's charts draw the report's own rows: the ranking, the month totals, income against spending, and
// net worth, from desktop's reports over a small budget.
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, reportChoices } from '../../src/engine/budget/reports/reports';
import { currencyOf } from '../../src/engine/core/currency';
import type { Entity } from '../../src/engine/sync';
import { monthly, ranked } from '../../src/engine/budget/charts';
import { defaultFilter } from '../../src/desktop/model/reports';

const usd = currencyOf('en_US', 'USD', 'en_US');
const E = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  {
    entityType: 'account',
    entityId: 'VISA',
    accountName: 'Visa',
    accountType: 'CreditCard',
    onBudget: true,
    sortableIndex: 1,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  ...['Rent', 'Food', 'Fuel', 'Gym'].map((name, i) => ({
    entityType: 'category',
    entityId: `C${i}`,
    masterCategoryId: 'M1',
    name,
    sortableIndex: i,
  })),
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  {
    entityType: 'transaction',
    entityId: 'T0',
    accountId: 'CHK',
    date: '2026-09-01',
    amount: 2000,
    payeeId: 'P1',
    categoryId: 'Category/__ImmediateIncome__',
    cleared: 'Cleared',
    accepted: true,
  },
  ...[
    [-0.1, 'C0'],
    [-0.2, 'C1'],
    [-5, 'C2'],
    [-1, 'C3'],
  ].map(([amount, categoryId], i) => ({
    entityType: 'transaction',
    entityId: `T${i + 1}`,
    accountId: i % 2 ? 'VISA' : 'CHK',
    date: `2026-10-0${i + 1}`,
    amount,
    payeeId: 'P1',
    categoryId,
    cleared: 'Uncleared',
    accepted: true,
  })),
] as unknown as Entity[];
const m = new Map(E.map((e) => [e.entityId, e]));
const report = (kind: Parameters<typeof buildReport>[2]) =>
  buildReport(
    m,
    emptyLog(),
    kind,
    { ...defaultFilter(reportChoices(m, emptyLog(), '2026-11-05')), from: '2026-09', to: '2026-10' },
    '2026-11-05',
  );

describe('the Reports page', () => {
  test('spending by category ranks the totals, the rest as Other, without float drift', () => {
    expect(ranked(report('spending-by-category'), 2, usd)).toEqual([
      { label: 'Fuel', amount: 5 },
      { label: 'Gym', amount: 1 },
      { label: 'Other (2)', amount: 0.3 },
    ]);
    expect(ranked(report('spending-by-category'), 3, usd).map((r) => r.label)).toEqual(['Fuel', 'Gym', 'Food', 'Rent']);
  });

  test('spending by category: the bars add up to TOTAL, Uncategorized and Hidden Categories included', () => {
    // Uncategorized and (on YNAB 4's rules) Hidden Categories are rows of their own with no categories under them; the
    // chart once took only category rows, so a budget's bars plus Other came to less than its TOTAL.
    const more = [
      ...E,
      {
        entityType: 'masterCategory',
        entityId: 'MasterCategory/__Hidden__',
        name: 'Hidden Categories',
        sortableIndex: 9,
      },
      {
        entityType: 'category',
        entityId: 'CH',
        masterCategoryId: 'MasterCategory/__Hidden__',
        name: 'Bills ` Old ` M1',
        sortableIndex: 0,
      },
      {
        entityType: 'transaction',
        entityId: 'TU',
        accountId: 'CHK',
        date: '2026-10-06',
        amount: -35,
        payeeId: 'P1',
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'TH',
        accountId: 'CHK',
        date: '2026-10-07',
        amount: -2.5,
        payeeId: 'P1',
        categoryId: 'CH',
        cleared: 'Uncleared',
        accepted: true,
      },
    ] as unknown as Entity[];
    const mm = new Map(more.map((e) => [e.entityId, e]));
    const r = buildReport(
      mm,
      emptyLog(),
      'spending-by-category',
      { ...defaultFilter(reportChoices(mm, emptyLog(), '2026-11-05')), from: '2026-09', to: '2026-10' },
      '2026-11-05',
    );
    const total = r.rows.find((x) => x.kind === 'total')?.total;
    expect(total).toBe(43.8);
    for (const n of [12, 2])
      expect(Math.round(ranked(r, n, usd).reduce((s, b) => s + b.amount, 0) * 100) / 100).toBe(total);
    expect(ranked(r, 12, usd).map((b) => b.label)).toEqual([
      'Uncategorized Transactions',
      'Fuel',
      'Hidden Categories',
      'Gym',
      'Food',
      'Rent',
    ]);
  });

  test('month by month: spending, income against spending, net worth', () => {
    expect(monthly(report('spending-trends'))).toEqual([
      { month: '2026-09', spending: 0 },
      { month: '2026-10', spending: 6.3 },
    ]);
    expect(monthly(report('income-expense'))).toEqual([
      { month: '2026-09', income: 2000, expenses: 0, net: 2000 },
      { month: '2026-10', income: 0, expenses: 6.3, net: -6.3 },
    ]);
    const nw = monthly(report('net-worth'));
    expect(nw[1]).toEqual({ month: '2026-10', net: 1993.7, assets: 1994.9, liabilities: 1.2 });
  });
});
