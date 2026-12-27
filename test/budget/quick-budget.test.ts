// Desktop's budget cell actions (src/engine/budget/plan/quick-budget.ts and record.ts): the Quick Budget amounts for one
// cell and for a whole month, with desktop's averages, and the overspending handling choice.
import { describe, expect, it } from 'vitest';
import { computeBudget } from '../../src/engine/core/math';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { cellSuggestions, fromNumbers } from '../../src/engine/budget/plan/quick-budget';
import { record, toggle } from '../../src/engine/budget/changes/record';
import type { Entity } from '../../src/engine/sync';

const HIDDEN = 'MasterCategory/__Hidden__';
const tx = (id: string, date: string, amount: number, categoryId: string) => ({
  entityType: 'transaction',
  entityId: id,
  accountId: 'ACC',
  date,
  amount,
  categoryId,
  cleared: 'Cleared',
});
const synced = new Map<string, Entity>(
  [
    { entityType: 'account', entityId: 'ACC', accountName: 'Bank', accountType: 'Checking', onBudget: true },
    {
      entityType: 'masterCategory',
      entityId: HIDDEN,
      name: 'Hidden Categories',
      type: 'OUTFLOW',
      sortableIndex: -1073741824,
    },
    { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1879048191 },
    {
      entityType: 'category',
      entityId: 'FOOD',
      name: 'Food',
      type: 'OUTFLOW',
      masterCategoryId: 'BILLS',
      sortableIndex: 1,
    },
    {
      entityType: 'category',
      entityId: 'RENT',
      name: 'Rent',
      type: 'OUTFLOW',
      masterCategoryId: 'BILLS',
      sortableIndex: 2,
    },
    {
      entityType: 'category',
      entityId: 'OLD',
      name: 'Bills ` Old ` BILLS',
      type: 'OUTFLOW',
      masterCategoryId: HIDDEN,
      sortableIndex: 1,
    },
    ...['01', '02', '03', '04', '05'].map((m) => ({
      entityType: 'monthlyBudget',
      entityId: `MB/2026-${m}`,
      month: `2026-${m}-01`,
    })),
    {
      entityType: 'monthlyCategoryBudget',
      entityId: 'MCB/2026-04/RENT',
      categoryId: 'RENT',
      parentMonthlyBudgetId: 'MB/2026-04',
      budgeted: 500,
    },
    {
      entityType: 'monthlyCategoryBudget',
      entityId: 'MCB/2026-04/OLD',
      categoryId: 'OLD',
      parentMonthlyBudgetId: 'MB/2026-04',
      budgeted: 40,
    },
    tx('T1', '2026-01-05', -30, 'FOOD'),
    tx('T2', '2026-02-05', -60, 'FOOD'),
    tx('T3', '2026-03-05', -90, 'FOOD'),
    tx('T4', '2026-04-05', -120, 'FOOD'),
    tx('T5', '2026-04-06', -500, 'RENT'),
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const TODAY = '2026-05-10';
const budgeted = (log: ReturnType<typeof record>['log'], id: string) => fold(synced, log).entities.get(id)?.budgeted;

describe('Quick Budget for one cell', () => {
  it('offers last month’s budget and outflows, the averages back from this month, and the balance to 0', () => {
    const source = fromNumbers(computeBudget(synced.values(), 2, '2026-06'), 2, () => new Map());
    expect(cellSuggestions(source, '2026-05', 'FOOD', TODAY)).toEqual([
      { kind: 'budgeted-last-month', amount: 0 },
      { kind: 'outflows-last-month', amount: 120 },
      { kind: 'average', amount: 90, months: 3 },
      // Only four months have any data, so the year's average is over four, as desktop words it.
      { kind: 'average-year', amount: 75, months: 4 },
      { kind: 'scheduled', amount: 0 },
      { kind: 'balance-to-zero', amount: 0 },
    ]);
    // April: its overspending is what it takes to bring the balance to 0.
    expect(cellSuggestions(source, '2026-04', 'FOOD', TODAY).at(-1)).toEqual({ kind: 'balance-to-zero', amount: 120 });
  });
});

describe('Quick Budget for a whole month', () => {
  it('fills only the empty cells of the shown categories, and can be undone', () => {
    const out = record(emptyLog(), { quickBudget: 'average', month: '2026-05', today: TODAY }, synced, ids());
    expect(out.done).toBe('budget-filled');
    expect(budgeted(out.log, 'MCB/2026-05/FOOD')).toBe(90);
    // 500 / 3, rounded.
    expect(budgeted(out.log, 'MCB/2026-05/RENT')).toBe(166.67);
    // Hidden categories are left alone.
    expect(budgeted(out.log, 'MCB/2026-05/OLD')).toBeUndefined();
    const back = toggle(out.log, out.entry, synced, ids());
    expect(budgeted(back!.log, 'MCB/2026-05/FOOD')).toBeUndefined();
  });

  it('leaves a cell with an amount, unless every cell is made 0', () => {
    const last = record(
      emptyLog(),
      { quickBudget: 'budgeted-last-month', month: '2026-05', today: TODAY },
      synced,
      ids(),
    );
    expect(budgeted(last.log, 'MCB/2026-05/RENT')).toBe(500);
    expect(budgeted(last.log, 'MCB/2026-05/FOOD')).toBeUndefined();
    expect(
      record(last.log, { quickBudget: 'budgeted-last-month', month: '2026-05', today: TODAY }, synced, ids()).done,
    ).toBe('nothing-to-fill');
    const zero = record(emptyLog(), { quickBudget: 'zero', month: '2026-04', today: TODAY }, synced, ids());
    expect(budgeted(zero.log, 'MCB/2026-04/RENT')).toBe(0);
    expect(budgeted(zero.log, 'MCB/2026-04/OLD')).toBe(40);
  });
});

describe('overspending handling', () => {
  it('keeps a category’s overspending in it from that month on, and only writes a change', () => {
    const out = record(emptyLog(), { overspending: 'Confined', month: '2026-04', categoryId: 'FOOD' }, synced, ids());
    expect(out.done).toBe('overspending-changed');
    const e = fold(synced, out.log).entities;
    expect(e.get('MCB/2026-04/FOOD')).toMatchObject({ overspendingHandling: 'Confined', budgeted: 0 });
    // May takes April's choice, so April's overspending carries into May's balance.
    const may = computeBudget(e.values(), 2).months.find((m) => m.month === '2026-05');
    expect(may?.categories.get('FOOD')).toMatchObject({ handling: 'Confined', balance: -12000 });
    expect(
      record(out.log, { overspending: 'Confined', month: '2026-05', categoryId: 'FOOD' }, synced, ids()).done,
    ).toBe(null);
    expect(
      record(emptyLog(), { overspending: 'AffectsBuffer', month: '2026-04', categoryId: 'FOOD' }, synced, ids()).done,
    ).toBe(null);
    const back = fold(synced, toggle(out.log, out.entry, synced, ids())!.log).entities;
    expect(back.get('MCB/2026-04/FOOD')?.overspendingHandling ?? null).toBe(null);
  });
});
