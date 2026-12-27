// Partway through the first read of a budget, its status lists the budget's categories from the full file (session.ts
// progressOf, budget/view/outline.ts), so the first open's screen draws the budget's own rows while the diffs come in.
import { describe, expect, it } from 'vitest';
import { createBudgets, type SyncProgress } from '../../src/engine/budget/session';
import { outlineOf } from '../../src/engine/budget/view/outline';
import type { Entity } from '../../src/engine/sync';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

describe('the first read of a budget lists its categories', () => {
  it('as the budget lists them once read, from the full file while its diffs come in', async () => {
    const budgets = createBudgets(new Origin(sampleBudget()).tab());
    const seen: SyncProgress[] = [];
    budgets.watch(() => {
      const p = budgets.opened().view().status.progress;
      if (p) seen.push(p);
    });
    const opened = await budgets.open(BUDGET);
    const outlined = seen.filter(
      (p): p is Extract<SyncProgress, { step: 'changes' }> => p.step === 'changes' && !!p.outline,
    );
    expect(outlined.length).toBeGreaterThan(0);
    const { outline } = outlined[0];
    const view = opened.view();
    expect(outline?.categories.length).toBeGreaterThan(2);
    expect(outline?.categories).toEqual(view.categories);
    expect(outline?.hiddenCategories).toEqual(view.hiddenCategories);
    expect(outline?.rules).toBe('ynab4');
  });
});

describe('outlineOf', () => {
  const e = (entityId: string, entityType: string, more: Record<string, unknown>): [string, Entity] => [
    entityId,
    { entityId, entityType, ...more },
  ];
  const file = new Map([
    e('M-2', 'masterCategory', { name: 'Fun', sortableIndex: 20 }),
    e('M-1', 'masterCategory', { name: 'Bills', sortableIndex: 10 }),
    e('C-3', 'category', { name: 'Movies', masterCategoryId: 'M-2', sortableIndex: 1 }),
    e('C-2', 'category', { name: 'Water', masterCategoryId: 'M-1', sortableIndex: 2 }),
    e('C-1', 'category', { name: 'Rent', masterCategoryId: 'M-1', sortableIndex: 1 }),
    e('C-4', 'category', { name: 'Gone', masterCategoryId: 'M-1', sortableIndex: 3, isTombstone: true }),
    e('C-5', 'category', { name: 'Old`Bills`Gym', masterCategoryId: 'MasterCategory/__Hidden__', sortableIndex: 1 }),
  ]);

  it('lists groups and categories in desktop order, without deleted ones, the hidden apart', () => {
    const { categories, hiddenCategories } = outlineOf(file, 'ynab4');
    expect(categories.filter((c) => !c.income).map((c) => `${c.group}/${c.name}`)).toEqual([
      'Bills/Rent',
      'Bills/Water',
      'Fun/Movies',
    ]);
    expect(hiddenCategories.map((c) => c.id)).toEqual(['C-5']);
  });

  it('changes nothing of the file it reads', () => {
    const before = JSON.stringify([...file]);
    outlineOf(file, 'nynab');
    expect(JSON.stringify([...file])).toBe(before);
  });
});
