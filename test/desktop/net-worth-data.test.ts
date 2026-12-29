// Net Worth's presentation data: each month's net worth, assets, debts and change from the month before, and the
// whole range's change. Made-up figures only, as every report test.
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport } from '../../src/engine/budget/reports/reports';
import type { Entity } from '../../src/engine/sync';
import { netWorthData } from '../../src/engine/budget/charts';
import { percentWords } from '../../src/desktop/model/reports';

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
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-08-01',
    amount: 1000,
    payeeId: 'P1',
    categoryId: 'Category/__ImmediateIncome__',
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'VISA',
    date: '2026-08-10',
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
    date: '2026-09-05',
    amount: -200,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Cleared',
    accepted: true,
  },
] as unknown as Entity[];
const map = new Map(E.map((e) => [e.entityId, e]));
const report = (from: string, to: string) =>
  buildReport(map, emptyLog(), 'net-worth', { from, to, accounts: null, categories: null, payees: null }, '2026-10-05');

describe('net worth data', () => {
  test('each month carries net worth, assets, debts and the change from the month before', () => {
    const data = netWorthData(report('2026-08', '2026-09'));
    expect(
      data.points.map((p) => ({
        month: p.month,
        net: p.net,
        assets: p.assets,
        debts: p.debts,
        change: p.change,
        pct: p.pct,
      })),
    ).toEqual([
      { month: '2026-08', net: 900, assets: 1000, debts: 100, change: 0, pct: null },
      { month: '2026-09', net: 700, assets: 800, debts: 100, change: -200, pct: (-200 / 900) * 100 },
    ]);
    expect(data.net).toBe(700);
    expect(data.assets).toBe(800);
    expect(data.debts).toBe(100);
    expect(data.change).toBe(-200);
    expect(data.changePct).toBe((-200 / 900) * 100);
  });

  test('the range change is the last month against the first, or has no percentage when the first was nil', () => {
    expect(netWorthData(report('2026-08', '2026-09')).changePct).toBe((-200 / 900) * 100);
    const fromNil = {
      ...report('2026-08', '2026-09'),
      months: ['2026-07', '2026-08'],
      rows: report('2026-08', '2026-09').rows.map((r) => (r.label === 'Net Worth' ? { ...r, values: [0, 900] } : r)),
      assets: [0, 1000],
      liabilities: [0, 100],
    };
    const data = netWorthData(fromNil);
    expect(data.change).toBe(900);
    expect(data.changePct).toBeNull();
    expect(data.points[1].change).toBe(900);
    expect(data.points[1].pct).toBeNull();
  });

  test('a negative month still measures its percentage against the size of the month before', () => {
    const base = report('2026-08', '2026-09');
    const negative = {
      ...base,
      months: ['2026-07', '2026-08'],
      rows: base.rows.map((r) => (r.label === 'Net Worth' ? { ...r, values: [-300, -820] } : r)),
      assets: [0, 0],
      liabilities: [300, 820],
    };
    const data = netWorthData(negative);
    expect(data.points[1].change).toBe(-520);
    expect(Math.round((data.points[1].pct ?? 0) * 10) / 10).toBe(-173.3);
    expect(data.debts).toBe(820);
  });

  test('percentages are grouped, one decimal and use U+2212 for a fall', () => {
    expect(percentWords(2253.6)).toBe('2,253.6%');
    expect(percentWords(-47.6)).toBe('−47.6%');
    expect(percentWords(0)).toBe('0.0%');
  });
});
