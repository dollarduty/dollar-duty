// Spending Trends' presentation data: each month's total and stack by group, its difference from the average, and the
// rounded money axis the chart draws. Made-up figures only, as every report test.
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, reportItems } from '../../src/engine/budget/reports/reports';
import type { Entity } from '../../src/engine/sync';
import { trendData, trendItems, trendPart, trendPick } from '../../src/engine/budget/charts';
import { niceAxis } from '../../src/desktop/model/reports';

const E = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'masterCategory', entityId: 'M2', name: 'Wants', sortableIndex: 1 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C2', masterCategoryId: 'M1', name: 'Food', sortableIndex: 1 },
  { entityType: 'category', entityId: 'C3', masterCategoryId: 'M2', name: 'Fun', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  ...(
    [
      ['T1', '2026-08-05', -100, 'C1'],
      ['T2', '2026-08-20', -50, 'C2'],
      ['T3', '2026-09-10', -200, 'C1'],
      ['T4', '2026-09-15', -100, 'C3'],
      ['T5', '2026-10-15', -150, 'C2'],
    ] as const
  ).map(([entityId, date, amount, categoryId]) => ({
    entityType: 'transaction',
    entityId,
    accountId: 'CHK',
    date,
    amount,
    payeeId: 'P1',
    categoryId,
    cleared: 'Uncleared',
    accepted: true,
  })),
] as unknown as Entity[];
const map = new Map(E.map((e) => [e.entityId, e]));
const filter = { from: '2026-08', to: '2026-10', accounts: null, categories: null, payees: null };
const report = buildReport(map, emptyLog(), 'spending-trends', filter, '2026-11-05');

describe('spending trends data', () => {
  test('each month stacks by group, with its total, delta and share of the average', () => {
    const data = trendData(report);
    expect(data.groups.map((g) => g.label)).toEqual(['Bills', 'Wants']);
    expect(data.total).toBe(600);
    expect(data.average).toBe(200);
    expect(
      data.points.map((p) => ({
        month: p.month,
        total: p.total,
        delta: p.delta,
        pct: Math.round((p.pct ?? 0) * 10) / 10,
      })),
    ).toEqual([
      { month: '2026-08', total: 150, delta: -50, pct: 25 },
      { month: '2026-09', total: 300, delta: 100, pct: 50 },
      { month: '2026-10', total: 150, delta: -50, pct: 25 },
    ]);
    const [bills, wants] = data.groups;
    expect(data.points.map((p) => p.values[bills.key])).toEqual([150, 200, 150]);
    expect(data.points.map((p) => p.values[wants.key])).toEqual([0, 100, 0]);
  });
});

describe('a part of a month’s bar', () => {
  const data = trendData(report);
  const items = reportItems(map, emptyLog(), 'spending-by-category', filter, '2026-11-05');

  test('each part’s transactions add up to it, a refund and one with no category among them', () => {
    const more = new Map(map);
    const add = (entityId: string, amount: number, categoryId: string | null) =>
      more.set(entityId, {
        entityType: 'transaction',
        entityId,
        accountId: 'CHK',
        date: '2026-09-20',
        amount,
        payeeId: 'P1',
        categoryId,
        cleared: 'Uncleared',
        accepted: true,
      } as unknown as Entity);
    add('T6', 30, 'C1');
    add('T7', -12.5, null);
    const all = trendData(buildReport(more, emptyLog(), 'spending-trends', filter, '2026-11-05'));
    const its = reportItems(more, emptyLog(), 'spending-by-category', filter, '2026-11-05');
    const parts = all.points
      .flatMap((p) => all.groups.map((g) => trendPart(all, trendPick(p.month, g.key))))
      .filter((x) => x !== null);
    expect(parts).toHaveLength(5);
    for (const part of parts)
      expect(trendItems(part, its).reduce((sum, i) => sum + i.amount, 0)).toBeCloseTo(part.value, 6);
  });

  test('lists that month’s and that group’s only', () => {
    const part = trendPart(data, trendPick('2026-08', 'M1'));
    expect(part && trendItems(part, items).map((i) => i.id)).toEqual(['T1', 'T2']);
  });

  test('is nothing when the chart no longer has it, or has nothing there', () => {
    for (const pick of [
      undefined,
      '',
      trendPick('2026-07', 'M1'),
      trendPick('2026-08', 'GONE'),
      trendPick('2026-08', 'M2'),
    ])
      expect(trendPart(data, pick)).toBeNull();
  });
});

describe('the money axis', () => {
  test('rounds to whole tick steps covering the values and zero', () => {
    expect(niceAxis([0, 150, 300, 150], 8)).toEqual({
      domain: [0, 320],
      ticks: [0, 40, 80, 120, 160, 200, 240, 280, 320],
    });
    expect(niceAxis([300, 520, 509.25, 655.25, 944.6, 609.99], 8)).toEqual({
      domain: [0, 960],
      ticks: [0, 120, 240, 360, 480, 600, 720, 840, 960],
    });
  });

  test('includes a negative month', () => {
    expect(niceAxis([-50, 120], 8)).toEqual({
      domain: [-50, 125],
      ticks: [-50, -25, 0, 25, 50, 75, 100, 125],
    });
  });

  test('a nil range has a single zero tick', () => {
    expect(niceAxis([0, 0], 8)).toEqual({ domain: [0, 1], ticks: [0] });
  });
});
