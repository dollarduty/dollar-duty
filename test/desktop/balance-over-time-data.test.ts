// Balance Over Time's presentation data and its engine figures: each account's month-end balance and change, grouped
// accounts summed into one line, filters, and the same balances under YNAB 4 and new-YNAB rules. Made-up figures only.
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, exportReport } from '../../src/engine/budget/reports/reports';
import type { Entity } from '../../src/engine/sync';
import { balanceOverTimeData } from '../../src/desktop/model/reports';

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
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Groceries', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-07-15',
    amount: 500,
    payeeId: 'P1',
    categoryId: 'Category/__ImmediateIncome__',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'CHK',
    date: '2026-08-05',
    amount: -100,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T3',
    accountId: 'CHK',
    date: '2026-09-10',
    amount: 250,
    payeeId: 'P1',
    categoryId: 'Category/__ImmediateIncome__',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T4',
    accountId: 'CHK',
    date: '2026-10-20',
    amount: -50,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T5',
    accountId: 'VISA',
    date: '2026-09-01',
    amount: -30,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T6',
    accountId: 'VISA',
    date: '2026-10-15',
    amount: 30,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
] as unknown as Entity[];
const map = new Map(E.map((e) => [e.entityId, e]));
const filter = (accounts: string[] | null = null) => ({
  from: '2026-08',
  to: '2026-10',
  accounts,
  categories: null,
  payees: null,
});

describe('balance over time data', () => {
  test('each account is a series of month-end balances with the change from the month before', () => {
    const report = buildReport(map, emptyLog(), 'balance-over-time', filter(), '2026-10-26');
    expect(report.kind).toBe('balance-over-time');
    expect(report.rows.find((r) => r.kind === 'total')?.label).toBe('Total');
    const data = balanceOverTimeData(report);
    expect(data.months).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(
      data.series.map((s) => ({
        key: s.key,
        name: s.name,
        balances: s.points.map((p) => p.balance),
        changes: s.points.map((p) => p.change),
        balance: s.balance,
        change: s.change,
      })),
    ).toEqual([
      { key: 'CHK', name: 'Checking', balances: [400, 650, 600], changes: [null, 250, -50], balance: 600, change: 200 },
      { key: 'VISA', name: 'Visa', balances: [0, -30, 0], changes: [null, -30, 30], balance: 0, change: 0 },
    ]);
    expect(data.balance).toBe(600);
    expect(data.change).toBe(200);
  });

  test('grouping sums the accounts into one Selected Accounts line', () => {
    const report = buildReport(map, emptyLog(), 'balance-over-time', filter(), '2026-10-26');
    const data = balanceOverTimeData(report, true);
    expect(data.series).toHaveLength(1);
    expect(data.series[0]).toMatchObject({ key: 'grouped', name: 'Selected Accounts', balance: 600, change: 200 });
    expect(data.series[0].points.map((p) => ({ month: p.month, balance: p.balance, change: p.change }))).toEqual([
      { month: '2026-08', balance: 400, change: null },
      { month: '2026-09', balance: 620, change: 220 },
      { month: '2026-10', balance: 600, change: -20 },
    ]);
    expect(data.balance).toBe(600);
  });

  test('the account filter narrows the report, and no accounts gives no series', () => {
    const visa = balanceOverTimeData(buildReport(map, emptyLog(), 'balance-over-time', filter(['VISA']), '2026-10-26'));
    expect(visa.series.map((s) => s.name)).toEqual(['Visa']);
    expect(visa.balance).toBe(0);
    const none = balanceOverTimeData(buildReport(map, emptyLog(), 'balance-over-time', filter([]), '2026-10-26'));
    expect(none.series).toEqual([]);
    expect(none.balance).toBe(0);
  });

  test('YNAB4 and nYNAB rules give the same account balances, as Net Worth does', () => {
    const yn = balanceOverTimeData(buildReport(map, emptyLog(), 'balance-over-time', filter(), '2026-10-26', 'ynab4'));
    const ny = balanceOverTimeData(buildReport(map, emptyLog(), 'balance-over-time', filter(), '2026-10-26', 'nynab'));
    const nw = buildReport(map, emptyLog(), 'net-worth', filter(), '2026-10-26', 'nynab');
    expect(ny).toEqual(yn);
    expect(nw.rows.filter((r) => r.kind === 'line').map((r) => r.values)).toEqual(
      yn.series.map((s) => s.points.map((p) => p.balance)),
    );
  });

  test('names the export after the report', () => {
    expect(
      exportReport(buildReport(map, emptyLog(), 'balance-over-time', filter(), '2026-10-26'), 'Home', map, emptyLog())
        .name,
    ).toBe("Home-Report-Balance Over Time Aug '26 to Oct '26.csv");
  });
});

describe('balance over time headline', () => {
  test('stops at this month when the range runs past it, so a future-dated transaction is not counted', () => {
    const future = new Map(map);
    future.set('T9', {
      entityType: 'transaction',
      entityId: 'T9',
      accountId: 'CHK',
      date: '2026-11-02',
      amount: 1000,
      payeeId: 'P1',
      categoryId: 'Category/__ImmediateIncome__',
      cleared: 'Uncleared',
      accepted: true,
    } as unknown as Entity);
    const range = { from: '2026-08', to: '2026-11', accounts: null, categories: null, payees: null };
    const report = buildReport(future, emptyLog(), 'balance-over-time', range, '2026-10-26');
    const data = balanceOverTimeData(report, false, 2, '2026-10');
    // The report runs to next month, as its default range does, and the chart draws November's future deposit...
    expect(data.months).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);
    expect(data.series[0].points.map((p) => p.balance)).toEqual([400, 650, 600, 1600]);
    // ...but the headline reads October, today's month.
    expect(data.series[0]).toMatchObject({ balance: 600, change: 200 });
    expect(data.balance).toBe(600);
    expect(data.change).toBe(200);
    // Without a month to stop at, the headline reads the range's end.
    expect(balanceOverTimeData(report).balance).toBe(1600);
  });

  test('a range wholly ahead of this month reads its first month', () => {
    const range = { from: '2026-11', to: '2026-11', accounts: ['CHK'], categories: null, payees: null };
    const data = balanceOverTimeData(
      buildReport(map, emptyLog(), 'balance-over-time', range, '2026-10-26'),
      false,
      2,
      '2026-10',
    );
    expect(data.balance).toBe(600);
    expect(data.change).toBe(0);
  });
});
