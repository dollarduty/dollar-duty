// What the inspector does with the categories picked on the budget page: Quick Budget for those alone (the change's
// categoryIds), and overspending covered among them (engine/edit coverAmong, the coverAmong change), one Undo each.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { coverAmong, quickBudgetChange } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const tx = (id: string, date: string, amount: number, categoryId: string) => ({
  entityType: 'transaction',
  entityId: id,
  accountId: 'ACC',
  date,
  amount,
  categoryId,
  cleared: 'Cleared',
});
const cat = (id: string, i: number) => ({
  entityType: 'category',
  entityId: id,
  name: id,
  type: 'OUTFLOW',
  masterCategoryId: 'BILLS',
  sortableIndex: i,
});
const synced = new Map<string, Entity>(
  [
    { entityType: 'account', entityId: 'ACC', accountName: 'Bank', accountType: 'Checking', onBudget: true },
    { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
    cat('FOOD', 1),
    cat('RENT', 2),
    cat('FUN', 3),
    ...['04', '05'].map((m) => ({ entityType: 'monthlyBudget', entityId: `MB/2026-${m}`, month: `2026-${m}-01` })),
    {
      entityType: 'monthlyCategoryBudget',
      entityId: 'MCB/2026-04/FOOD',
      categoryId: 'FOOD',
      parentMonthlyBudgetId: 'MB/2026-04',
      budgeted: 100,
    },
    {
      entityType: 'monthlyCategoryBudget',
      entityId: 'MCB/2026-04/RENT',
      categoryId: 'RENT',
      parentMonthlyBudgetId: 'MB/2026-04',
      budgeted: 500,
    },
    {
      entityType: 'monthlyCategoryBudget',
      entityId: 'MCB/2026-04/FUN',
      categoryId: 'FUN',
      parentMonthlyBudgetId: 'MB/2026-04',
      budgeted: 30,
    },
    tx('T1', '2026-05-05', -80, 'FUN'),
  ].map((e) => [e.entityId, e as Entity]),
);

function ids(): Ids {
  let n = 0;
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}
const budgeted = (log: ReturnType<typeof record>['log'], id: string) => fold(synced, log).entities.get(id)?.budgeted;

describe('Quick Budget for the categories picked', () => {
  it('fills only the picked categories’ empty cells, and is undone at once', () => {
    const out = record(
      emptyLog(),
      quickBudgetChange('budgeted-last-month', '2026-05', '2026-05-10', ['FOOD', 'FUN']),
      synced,
      ids(),
    );
    expect(out.done).toBe('budget-filled');
    expect(budgeted(out.log, 'MCB/2026-05/FOOD')).toBe(100);
    expect(budgeted(out.log, 'MCB/2026-05/FUN')).toBe(30);
    expect(budgeted(out.log, 'MCB/2026-05/RENT')).toBeUndefined();
    const back = toggle(out.log, out.entry, synced, ids());
    expect(budgeted(back!.log, 'MCB/2026-05/FOOD')).toBeUndefined();
  });

  it('sets only the picked to 0, and says so', () => {
    const out = record(emptyLog(), quickBudgetChange('zero', '2026-04', '2026-05-10', ['FOOD']), synced, ids());
    expect(budgeted(out.log, 'MCB/2026-04/FOOD')).toBe(0);
    expect(budgeted(out.log, 'MCB/2026-04/RENT')).toBe(500);
    expect(out.log.acts.at(-1)?.label).toBe('Quick Budget for 2026-04 (1 category): budgets set to 0');
  });

  it('without categoryIds still fills the whole month', () => {
    const out = record(emptyLog(), quickBudgetChange('budgeted-last-month', '2026-05', '2026-05-10'), synced, ids());
    expect(budgeted(out.log, 'MCB/2026-05/RENT')).toBe(500);
  });
});

describe('Cover overspending among the categories picked', () => {
  // May: FOOD 100, RENT 500 carried; FUN 30 − 80 = −50 overspent (Available, the third figure).
  const may = {
    month: '2026-05',
    categories: {
      FOOD: [0, 0, 100] as [number, number, number],
      RENT: [0, 0, 500] as [number, number, number],
      FUN: [0, -80, -50] as [number, number, number],
    },
  };

  it('takes what the overspent need from the others, in the order picked', () => {
    const r = coverAmong(may, ['FUN', 'FOOD', 'RENT'], 2);
    expect(r).toEqual({ change: { coverAmong: { FOOD: -50, FUN: 50 }, month: '2026-05' }, covered: 50, short: 0 });
  });

  it('covers as far as the money picked goes, and says what stays overspent', () => {
    const small = { ...may, categories: { ...may.categories, FOOD: [0, 0, 20] as [number, number, number] } };
    expect(coverAmong(small, ['FUN', 'FOOD'], 2)).toEqual({
      change: { coverAmong: { FOOD: -20, FUN: 20 }, month: '2026-05' },
      covered: 20,
      short: 30,
    });
    expect(coverAmong(may, ['FOOD', 'RENT'], 2).change).toBeNull();
  });

  it('moves the money as one act that Available to Budget doesn’t see, undone at once', () => {
    const out = record(emptyLog(), { coverAmong: { FOOD: -50, FUN: 50 }, month: '2026-05' }, synced, ids());
    expect(out.done).toBe('money-moved');
    expect(budgeted(out.log, 'MCB/2026-05/FOOD')).toBe(-50);
    expect(budgeted(out.log, 'MCB/2026-05/FUN')).toBe(50);
    const back = toggle(out.log, out.entry, synced, ids());
    expect(budgeted(back!.log, 'MCB/2026-05/FUN')).toBeUndefined();
  });

  it('refuses amounts that don’t add up to nothing, or a category that isn’t one', () => {
    expect(record(emptyLog(), { coverAmong: { FOOD: -40, FUN: 50 }, month: '2026-05' }, synced, ids()).done).toBeNull();
    expect(record(emptyLog(), { coverAmong: { ACC: -50, FUN: 50 }, month: '2026-05' }, synced, ids()).done).toBeNull();
  });
});
