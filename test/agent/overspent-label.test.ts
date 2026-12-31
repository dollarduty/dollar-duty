// A month's budget calls a category overspent only when its Available is negative, however its overspending is handled.
import { describe, expect, it } from 'vitest';
import { addAccount } from '../../src/engine/agent/accounts-write';
import { assign } from '../../src/engine/agent/budget-write';
import { createCategory, hideCategory } from '../../src/engine/agent/categories-write';
import { type BudgetResult, budget } from '../../src/engine/agent/read';
import { addTransactions } from '../../src/engine/agent/transactions-write';
import type { AgentContext } from '../../src/engine/agent/types';
import { setUpAgent } from './helpers';

const month = '2025-11';

/** Sets the category to keep its overspending from `month` on. */
function carry(ctx: AgentContext, name: string) {
  const id = budget(ctx, { month }).categories.find((c) => c.name === name)?.id;
  if (!id) throw new Error(`No category ${name}`);
  expect(ctx.budget.change({ overspending: 'Confined', month, categoryId: id }).saved).toBe(true);
}

/** A new category with `budgeted` assigned and `spent` from the Wallet in `month`. */
async function category(ctx: AgentContext, name: string, budgeted: number, spent: number) {
  await createCategory(ctx, { group: 'Everyday Expenses', name });
  if (budgeted) await assign(ctx, { month, category: name, amount: budgeted });
  if (spent)
    await addTransactions(ctx, {
      rows: [{ account: 'Wallet', date: `${month}-05`, payee: 'Sample Shop', amount: -spent, category: name }],
    });
}

const row = (result: BudgetResult, name: string) => result.categories.find((c) => c.name === name);
const listed = (result: BudgetResult, name: string) => result.overspending.find((o) => o.category === name);
const textLine = (result: BudgetResult, name: string) =>
  result.summary.split('\n').find((line) => line.startsWith(`  ${name}: `));

describe('the overspent label in a month budget', () => {
  it('leaves a debt category at 0 unmarked', async () => {
    const { ctx } = await setUpAgent();
    await addAccount(ctx, { name: 'Sample Card', type: 'credit-card', balance: '900', date: '2025-10-01' });
    await assign(ctx, { month, category: 'Sample Card', amount: 900 });
    const result = budget(ctx, { month });
    const debt = result.groups.filter((g) => g.debt).flatMap((g) => g.categories);
    expect(debt.map((c) => [c.name, c.available, c.overspent])).toEqual([['Sample Card', 0, false]]);
    expect(listed(result, 'Sample Card')).toBeUndefined();
    expect(textLine(result, 'Sample Card')).toMatch(/Available \S+0\.00$/);
  });

  it('leaves a category that would carry, at 0 or above, unmarked, hidden or not', async () => {
    const { ctx } = await setUpAgent();
    await category(ctx, 'Kites', 0, 0);
    await category(ctx, 'Lanterns', 25, 0);
    await category(ctx, 'Marbles', 0, 0);
    for (const name of ['Kites', 'Lanterns', 'Marbles']) carry(ctx, name);
    await hideCategory(ctx, { category: 'Marbles' });
    const result = budget(ctx, { month });
    for (const [name, available] of [
      ['Kites', 0],
      ['Lanterns', 25],
      // A hidden category is listed under the name of the group it came from.
      ['Everyday Expenses: Marbles', 0],
    ] as const) {
      expect(row(result, name)).toMatchObject({ available, overspent: false });
      expect(listed(result, name)).toBeUndefined();
      expect(textLine(result, name)).not.toContain('overspent');
    }
  });

  it('marks a negative category, saying when its overspending is carried', async () => {
    const { ctx } = await setUpAgent();
    await category(ctx, 'Kites', 0, 12);
    await category(ctx, 'Lanterns', 0, 7);
    carry(ctx, 'Lanterns');
    const result = budget(ctx, { month });
    expect(row(result, 'Kites')).toMatchObject({ available: -12, overspent: true });
    expect(row(result, 'Lanterns')).toMatchObject({ available: -7, overspent: true });
    expect(listed(result, 'Kites')).toMatchObject({ available: -12, kind: 'cash' });
    expect(listed(result, 'Lanterns')).toMatchObject({ available: -7, kind: 'carry' });
    expect(textLine(result, 'Kites')).toMatch(/ \(overspent\)$/);
    expect(textLine(result, 'Lanterns')).toMatch(/ \(overspent, carried\)$/);
    expect(result.summary).toMatch(/^Overspending: .*Kites.*Lanterns/m);
  });

  it('has no Overspending line when nothing is overspent', async () => {
    const { ctx } = await setUpAgent();
    await addAccount(ctx, { name: 'Sample Card', type: 'credit-card', balance: '900', date: '2025-10-01' });
    // The fixture's own overspending in this month, covered.
    for (const o of budget(ctx, { month }).overspending.filter((c) => c.available < 0)) {
      const budgeted = row(budget(ctx, { month }), o.category)?.budgeted ?? 0;
      await assign(ctx, { month, category: o.category, amount: budgeted - o.available });
    }
    const result = budget(ctx, { month });
    expect(result.overspending).toEqual([]);
    expect(result.summary).not.toContain('Overspending:');
  });
});
