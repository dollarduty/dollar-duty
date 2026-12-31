// Transfers in and out of the budget from the command line: which side needs a category, and giving it one afterwards.
import { describe, expect, it } from 'vitest';
import type { AgentContext } from '../../src/engine/agent';
import { budget, needsCategoryCommand, transactions } from '../../src/engine/agent/read';
import { addTransactions, categorize, editTransaction } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { setUpAgent } from './helpers';

const FUND = 'Harbor Fund';
const month = '2025-11';

/** The fixture with an off-budget account. */
async function setUpFund() {
  const { ctx } = await setUpAgent();
  ctx.budget.change({
    addAccount: { name: FUND, type: 'InvestmentAccount', onBudget: false },
    balance: 0,
    date: '2025-11-01',
  });
  await ctx.budget.sync();
  return ctx;
}

/** Adds a transfer and returns the ids of its two sides, the budget's first. */
async function transfer(ctx: AgentContext, from: string, to: string, category?: string) {
  const row = { date: '2025-11-06', amount: '-40', account: from, transferTo: to, ...(category && { category }) };
  await addTransactions(ctx, { rows: [row] });
  const side = (name: string) =>
    transactions(ctx, { account: name, from: '2025-11-06', to: '2025-11-06' }).transactions[0].id;
  return from === FUND ? [side(to), side(from)] : [side(from), side(to)];
}

const listed = (ctx: AgentContext) => needsCategoryCommand(ctx).rows.map((r) => r.id);
const categoryOf = (ctx: AgentContext, id: string) => ctx.budget.ledger().transaction(id)?.categoryId ?? null;
const activity = (ctx: AgentContext, name: string) =>
  budget(ctx, { month }).categories.find((c) => c.name === name)?.activity ?? 0;
/** What the app's own search lists. */
const inTheApp = (ctx: AgentContext) =>
  ctx.budget
    .search('all', 'Is:NeedsCategory')
    .rows.map((r) => r.id)
    .sort();

describe('which side of a transfer needs a category', () => {
  it('lists neither side of a categorized one', async () => {
    const ctx = await setUpFund();
    const before = listed(ctx);
    await transfer(ctx, 'Wallet', FUND, 'Groceries');
    expect(listed(ctx)).toEqual(before);
  });

  it.each([
    ['Wallet', FUND],
    [FUND, 'Wallet'],
  ])('lists only the budget side of an uncategorized one from %s to %s', async (from, to) => {
    const ctx = await setUpFund();
    const [mine, other] = await transfer(ctx, from, to);
    for (const ids of [
      listed(ctx),
      transactions(ctx, { uncategorized: true }).transactions.map((t) => t.id),
      transactions(ctx, { category: 'uncategorized' }).transactions.map((t) => t.id),
    ]) {
      expect(ids).toContain(mine);
      expect(ids).not.toContain(other);
    }
  });

  it('lists what the app lists: not a zero amount, nor the other side of a split line', async () => {
    const ctx = await setUpFund();
    const row = { account: 'Wallet', date: '2025-11-07', payee: 'Cafe' };
    await addTransactions(ctx, {
      rows: [
        { ...row, amount: '0' },
        { ...row, amount: '-5' },
        {
          ...row,
          amount: '-30',
          splits: [
            { category: 'Groceries', amount: '-10', transferTo: FUND },
            { amount: '-20', transferTo: FUND },
          ],
        },
      ],
    });
    await transfer(ctx, 'Wallet', FUND);
    expect([...new Set(listed(ctx))].sort()).toEqual(inTheApp(ctx));
    expect(
      transactions(ctx, { uncategorized: true })
        .transactions.map((t) => t.id)
        .sort(),
    ).toEqual(inTheApp(ctx));
    expect(needsCategoryCommand(ctx).rows.filter((r) => r.amount === 0)).toEqual([]);
  });
});

describe('giving a transfer its category afterwards', () => {
  it('categorize gives it to the budget side, counts it as spending, and undoes', async () => {
    const ctx = await setUpFund();
    const [mine, other] = await transfer(ctx, 'Wallet', FUND);
    const was = activity(ctx, 'Groceries');
    const result = await categorize(ctx, { ids: [mine, other], category: 'Groceries' });
    expect(result.changed.map((c) => c.id)).toEqual([mine]);
    expect(result.skipped.map((s) => s.id)).toEqual([other]);
    expect([categoryOf(ctx, mine), categoryOf(ctx, other)]).toEqual(['A16', null]);
    expect(activity(ctx, 'Groceries')).toBeCloseTo(was - 40, 2);
    expect(listed(ctx)).not.toContain(mine);
    await undo(ctx, {});
    expect(categoryOf(ctx, mine)).toBeNull();
    expect(activity(ctx, 'Groceries')).toBeCloseTo(was, 2);
  });

  it('edit changes and removes it, and an edit of the memo keeps it', async () => {
    const ctx = await setUpFund();
    const [mine] = await transfer(ctx, 'Wallet', FUND);
    expect((await editTransaction(ctx, { id: mine, fields: { category: 'Groceries' } })).changed).toBe(true);
    await editTransaction(ctx, { id: mine, fields: { memo: 'monthly saving' } });
    expect(categoryOf(ctx, mine)).toBe('A16');
    await editTransaction(ctx, { id: mine, fields: { category: 'none' } });
    expect(categoryOf(ctx, mine)).toBeNull();
    await undo(ctx, {});
    expect(categoryOf(ctx, mine)).toBe('A16');
  });

  it('says where the category goes when given the off-budget side', async () => {
    const ctx = await setUpFund();
    const [mine, other] = await transfer(ctx, 'Wallet', FUND);
    await expect(editTransaction(ctx, { id: other, fields: { category: 'Groceries' } })).rejects.toThrow('other side');
    expect(categoryOf(ctx, mine)).toBeNull();
  });

  it('leaves a transfer between budget accounts without one', async () => {
    const ctx = await setUpFund();
    const [mine, other] = await transfer(ctx, 'Wallet', 'Savings');
    const result = await categorize(ctx, { ids: [mine, other], category: 'Groceries' });
    expect(result.changed).toEqual([]);
    expect(result.skipped).toHaveLength(2);
  });
});

describe('the app’s own edits of a transfer', () => {
  it('a category picked on the off-budget side goes to the budget side, and an edit there with none keeps it', async () => {
    const ctx = await setUpFund();
    const [mine, other] = await transfer(ctx, 'Wallet', FUND);
    ctx.budget.change({ edit: other, set: { categoryId: 'A16' } });
    expect([categoryOf(ctx, mine), categoryOf(ctx, other)]).toEqual(['A16', null]);
    ctx.budget.change({ edit: other, set: { memo: 'from the fund', categoryId: null } });
    expect(categoryOf(ctx, mine)).toBe('A16');
  });
});
