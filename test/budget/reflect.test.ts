// The Reports tab's cards (src/engine/budget/reports/reflect.ts): read off the same reports their cards open, so a card's
// figure and its report's never differ.
import { describe, expect, it } from 'vitest';
import {
  ages,
  flows,
  monthsBack,
  niceCeiling,
  spendingBreakdown,
  worth,
} from '../../src/engine/budget/reports/reflect';
import type { Report, ReportRow } from '../../src/engine/budget/reports/reports';
import type { Month } from '../../src/engine/budget/model';

const row = (
  label: string,
  kind: ReportRow['kind'],
  values: number[],
  children: ReportRow[] = [],
  key?: string,
): ReportRow => ({
  label,
  master: null,
  values,
  average: values.reduce((s, v) => s + v, 0) / values.length,
  total: values.reduce((s, v) => s + v, 0),
  kind,
  key,
  exported: true,
  labelOnly: false,
  children,
});

const report = (kind: Report['kind'], months: string[], rows: ReportRow[], extra: Partial<Report> = {}): Report =>
  ({ kind, months, columns: months, rows, ...extra }) as Report;

describe('spendingBreakdown', () => {
  const spending = report(
    'spending-by-category',
    ['2026-11'],
    [
      row(
        'Everyday',
        'group',
        [180],
        [
          row('Groceries', 'line', [120], [], 'FOOD'),
          row('Fuel', 'line', [60], [], 'GAS'),
          row('Coffee', 'line', [-15], [], 'COFFEE'),
        ],
      ),
      row('Bills', 'group', [300], [row('Rent', 'line', [300], [], 'RENT')]),
      row('Uncategorized Transactions', 'group', [7]),
      row('TOTAL', 'total', [472]),
    ],
  );

  it("takes the report's total, money back counted against it, and its largest categories", () => {
    const b = spendingBreakdown(spending, 2);
    expect(b.total).toBe(472);
    expect(b.top.map((s) => [s.name, s.spent])).toEqual([
      ['Rent', 300],
      ['Groceries', 120],
    ]);
    // Fuel and Uncategorized, less Coffee's money back.
    expect(b.rest).toBe(52);
  });

  it('leaves money back out of the categories it names', () => {
    expect(spendingBreakdown(spending, 10).top.map((s) => s.name)).toEqual([
      'Rent',
      'Groceries',
      'Fuel',
      'Uncategorized Transactions',
    ]);
  });

  it('is empty without a report', () => {
    expect(spendingBreakdown(null)).toEqual({ total: 0, top: [], rest: 0 });
  });
});

it("reads income and spending off Income vs. Expense's totals, spending as a positive amount", () => {
  const r = report(
    'income-expense',
    ['2026-10', '2026-11'],
    [
      row('Total Income', 'total', [5000, 5100]),
      row('Total Expenses', 'total', [3000, 4380.8]),
      row('Net Income', 'total', [2000, 719.2]),
    ],
  );
  expect(flows(r)).toEqual([
    { month: '2026-10', income: 5000, spending: 3000 },
    { month: '2026-11', income: 5100, spending: 4380.8 },
  ]);
  expect(flows(null)).toEqual([]);
});

it("reads assets, debts and net worth off Net Worth's report", () => {
  const r = report('net-worth', ['2026-10', '2026-11'], [row('Net Worth', 'total', [-100, -138648.58])], {
    assets: [900, 74000.91],
    liabilities: [1000, 212649.49],
  });
  expect(worth(r)).toEqual([
    { month: '2026-10', assets: 900, debts: 1000, net: -100 },
    { month: '2026-11', assets: 74000.91, debts: 212649.49, net: -138648.58 },
  ]);
});

it('takes the age of money of the last months up to the one asked', () => {
  const months = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map(
    (month, i) => ({ month, ageOfMoney: i === 0 ? null : i * 10 }) as Month,
  );
  expect(ages(months, '2026-11')).toEqual([
    { month: '2026-08', days: null },
    { month: '2026-09', days: 10 },
    { month: '2026-10', days: 20 },
    { month: '2026-11', days: 30 },
  ]);
});

it('counts months back across a year', () => {
  expect(monthsBack('2026-12')).toBe('2026-09');
  expect(monthsBack('2027-02')).toBe('2026-11');
  expect(monthsBack('2027-01', 1)).toBe('2027-01');
});

it('rounds an axis up to a figure that reads cleanly', () => {
  expect(niceCeiling(0)).toBe(0);
  expect(niceCeiling(54)).toBe(60);
  expect(niceCeiling(7600)).toBe(8000);
  expect(niceCeiling(229_000)).toBe(250_000);
  expect(niceCeiling(1000)).toBe(1000);
  expect(niceCeiling(0.4)).toBeCloseTo(0.4);
});
