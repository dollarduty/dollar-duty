// How far the first read of a budget is, on its status (session.ts progressOf), for the first open's screen: shown while
// the phone has no copy of the budget, and never once it has one, so a later sync redraws nothing for it.
import { describe, expect, it } from 'vitest';
import { createBudgets, type SyncProgress } from '../../src/engine/budget/session';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

function phone() {
  const budgets = createBudgets(new Origin(sampleBudget()).tab());
  const seen: SyncProgress[] = [];
  budgets.watch(() => {
    const p = budgets.opened().view().status.progress;
    if (p) seen.push(p);
  });
  return { budgets, seen };
}

describe('the first read of a budget', () => {
  it('says how far it is while the phone has no copy, and nothing once it is read', async () => {
    const { budgets, seen } = phone();
    const opened = await budgets.open(BUDGET);
    expect(seen[0]).toEqual({ step: 'read' });
    expect(seen.at(-1)).toMatchObject({ step: 'changes' });
    expect(opened.view().loaded).toBe(true);
    expect(opened.view().status.progress).toBeUndefined();
  });

  it('says nothing of it in a later sync', async () => {
    const { budgets, seen } = phone();
    const opened = await budgets.open(BUDGET);
    seen.length = 0;
    await opened.sync();
    expect(seen).toEqual([]);
  });
});
