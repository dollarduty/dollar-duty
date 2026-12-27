// The showcase budget the landing page's pictures are taken of (src/adapters/browser/demo-showcase.ts): on the pictures'
// day, this month has every kind of Available the Budget tab colours, and the rest reads as a budget that is kept.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShowcase, SHOWCASE_BUDGET } from '../../src/adapters/browser/demo';
import { createBudgets } from '../../src/engine/budget/session';
import { openFolder } from '../../src/engine/sync';
import { Origin } from '../support/origin';

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-11-17T17:00:00Z'), toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

async function opened() {
  const io = await loadShowcase();
  const budgets = createBudgets(new Origin(io).tab());
  expect(await budgets.start()).toBeNull();
  expect(budgets.opened().path).toBe(SHOWCASE_BUDGET);
  return { io, view: budgets.opened().view() };
}

describe('the showcase budget', () => {
  it('is whole: desktop would open it, and every category and payee a transaction names is there', async () => {
    const { io } = await opened();
    const { entities, opens } = await openFolder(io, SHOWCASE_BUDGET, { as: 'desktop' });
    expect(opens).toBe(true);
    const all = [...entities.values()] as Record<string, unknown>[];
    const spent = all.filter((e) => e.entityType === 'transaction');
    expect(spent.length).toBeGreaterThan(40);
    for (const t of spent) {
      expect(entities.has(t.payeeId as string), String(t.payeeId)).toBe(true);
      if (String(t.categoryId).startsWith('SHOW-'))
        expect(entities.has(t.categoryId as string), String(t.categoryId)).toBe(true);
    }
  });

  it('has money left, spent to zero, overspent and short of a target, all this month', async () => {
    const { view } = await opened();
    const month = view.months.find((m) => m.month === '2026-11')!;
    const available = (id: string) => month.categories[`SHOW-C-${id}`][2];
    expect(available('groceries')).toBeGreaterThan(0);
    expect(available('rent')).toBe(0);
    expect(available('streaming')).toBeLessThan(0);
    expect(month.targets?.['SHOW-C-phone']?.state).toBe('underfunded');
    expect(month.availableToBudget).toBeGreaterThan(0);
    // Only this month is overspent, and the card owes only what it was used for since it was last paid.
    for (const m of view.months.filter((x) => x.month < '2026-11'))
      expect(Math.min(...Object.values(m.categories).map((c) => c[2])), m.month).toBeGreaterThanOrEqual(0);
    expect(view.accounts.find((x) => x.name === 'Travel Card')?.balance).toBeGreaterThan(-1000);
  });
});
