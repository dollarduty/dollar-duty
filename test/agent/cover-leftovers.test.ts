// Covering overspending from leftovers (cover-spending --leftovers): the moves, what is short, what is left alone, debt,
// Available to Budget, a dry run, one undo, a refused --to, the command without the flag, and the currency's digits. Temp
// copies of the Two fixture and of budgets made as create-budget makes them; made-up names and figures only.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';
import { runCli } from '../../src/cli/main';
import type { AgentContext } from '../../src/engine/agent';
import { addAccount } from '../../src/engine/agent/accounts-write';
import { assign } from '../../src/engine/agent/budget-write';
import { createCategory, createGroup } from '../../src/engine/agent/categories-write';
import { coverSpending } from '../../src/engine/agent/cover';
import { budget, categories } from '../../src/engine/agent/read';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { setTarget } from '../../src/engine/agent/targets-write';
import { addTransactions } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { createBudgets } from '../../src/engine/budget/session';
import { folderBytes, setUpAgent } from './helpers';

const MONTH = '2026-12';

const cell = (ctx: AgentContext, name: string) => budget(ctx, { month: MONTH }).categories.find((c) => c.name === name);
const idOf = (ctx: AgentContext, name: string) => categories(ctx).categories.find((c) => c.name === name)?.id ?? '';
const availableToBudget = (ctx: AgentContext) =>
  ctx.budget.view().months.find((m) => m.month === MONTH)?.availableToBudget;
const everyCell = (ctx: AgentContext) =>
  budget(ctx, { month: MONTH }).categories.map((c) => [c.name, c.budgeted, c.activity, c.available]);

/**
 * Made-up spending for one month. Eating Out (100 budgeted, 40 spent) and Books (50, 10) have money left over and spent
 * some of it; Car Fund has a target (300, 20 spent); Gifts (70 spent) and Presents have nothing budgeted, so are overspent.
 */
async function spendingMonth(ctx: AgentContext): Promise<void> {
  await createCategory(ctx, { group: 'Everyday Expenses', name: 'Eating Out' });
  await createCategory(ctx, { group: 'Everyday Expenses', name: 'Books' });
  await createCategory(ctx, { group: 'Savings Goals', name: 'Car Fund' });
  await createCategory(ctx, { group: 'Giving', name: 'Gifts' });
  await createCategory(ctx, { group: 'Giving', name: 'Presents' });
  await assign(ctx, { month: MONTH, category: 'Eating Out', amount: '100' });
  await assign(ctx, { month: MONTH, category: 'Books', amount: '50' });
  await assign(ctx, { month: MONTH, category: 'Car Fund', amount: '300' });
  await setTarget(ctx, { category: 'Car Fund', amount: '300', every: 'month' });
  await addTransactions(ctx, {
    rows: [
      { account: 'Wallet', date: '2026-12-05', payee: 'Corner Cafe', category: 'Eating Out', amount: '-40' },
      { account: 'Wallet', date: '2026-12-06', payee: 'Page Turner', category: 'Books', amount: '-10' },
      { account: 'Wallet', date: '2026-12-07', payee: 'Garage', category: 'Car Fund', amount: '-20' },
      { account: 'Wallet', date: '2026-12-08', payee: 'Gift Shop', category: 'Gifts', amount: '-70' },
    ],
  });
}

describe('cover-spending --leftovers', () => {
  it('covers an overspent category in full, taking from the largest leftover first and as many as it takes', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.moves?.map((m) => [m.from, m.to, m.amount])).toEqual([
        ['Eating Out', 'Gifts', 60],
        ['Books', 'Gifts', 10],
      ]);
      expect(result.covered).toEqual([
        {
          month: MONTH,
          categoryId: idOf(ctx, 'Gifts'),
          category: 'Gifts',
          overspent: 70,
          budgetedBefore: 0,
          budgetedAfter: 70,
        },
      ]);
      expect(result.total).toBe(70);
      expect(result.uncovered).toEqual([]);
      expect(result.changed).toBe(true);
      expect(cell(ctx, 'Gifts')?.available).toBe(0);
      expect(cell(ctx, 'Eating Out')?.available).toBe(0);
      expect(cell(ctx, 'Books')?.available).toBe(30);
      expect(result.summary).toContain('Covered $70.00 of overspending in 2026-12 from leftovers:');
      expect(result.summary).toContain('  Move $60.00 from Eating Out to Gifts');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('takes from equal leftovers in the budget’s order, not by name', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      // Both have 40 left; Eating Out comes first in the budget, Books second, though Books comes first by name.
      await createCategory(ctx, { group: 'Everyday Expenses', name: 'Eating Out' });
      await createCategory(ctx, { group: 'Everyday Expenses', name: 'Books' });
      await createCategory(ctx, { group: 'Giving', name: 'Gifts' });
      await assign(ctx, { month: MONTH, category: 'Eating Out', amount: '80' });
      await assign(ctx, { month: MONTH, category: 'Books', amount: '100' });
      await addTransactions(ctx, {
        rows: [
          { account: 'Wallet', date: '2026-12-05', payee: 'Corner Cafe', category: 'Eating Out', amount: '-40' },
          { account: 'Wallet', date: '2026-12-06', payee: 'Page Turner', category: 'Books', amount: '-60' },
          { account: 'Wallet', date: '2026-12-08', payee: 'Gift Shop', category: 'Gifts', amount: '-50' },
        ],
      });
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.moves?.map((m) => [m.from, m.amount])).toEqual([
        ['Eating Out', 40],
        ['Books', 10],
      ]);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('leaves a category with a target, and one nothing was spent from, untouched, and lists them', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      const touched = (result.moves ?? []).flatMap((m) => [m.from, m.to]);
      expect(touched).not.toContain('Car Fund');
      expect(touched).not.toContain('Groceries');
      expect(result.otherLeftovers?.map((o) => [o.category, o.reason])).toEqual([
        ['Groceries', 'no-spending'],
        ['Car Fund', 'target'],
      ]);
      expect(result.otherLeftovers?.[1]).toMatchObject({ categoryId: idOf(ctx, 'Car Fund'), available: 280 });
      expect(cell(ctx, 'Car Fund')).toMatchObject({ budgeted: 300, activity: -20, available: 280 });
      expect(cell(ctx, 'Groceries')?.available).toBe(452.65);
      expect(result.summary).toContain('Other leftovers, not touched: Groceries $452.65 (nothing was spent from it');
      expect(result.summary).toContain('Car Fund $280.00 (it has a target)');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('covers as far as the leftovers go, and reports what remains uncovered per category', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      await addTransactions(ctx, {
        rows: [{ account: 'Wallet', date: '2026-12-09', payee: 'Toy Shop', category: 'Presents', amount: '-50' }],
      });
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.covered.map((c) => [c.category, c.overspent])).toEqual([
        ['Gifts', 70],
        ['Presents', 30],
      ]);
      expect(result.uncovered).toEqual([{ categoryId: idOf(ctx, 'Presents'), category: 'Presents', amount: 20 }]);
      expect(result.total).toBe(100);
      expect(cell(ctx, 'Books')?.available).toBe(0);
      expect(cell(ctx, 'Eating Out')?.available).toBe(0);
      expect(cell(ctx, 'Presents')).toMatchObject({ activity: -50, available: -20 });
      expect(result.summary).toContain('Still overspent, not covered: Presents $20.00.');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('leaves debt alone, as a source and as a category to cover', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      // Visa: owed 900 from before, with 1000 budgeted this month, so it has money left over and no spending.
      // Store Card: owed 400 from before, nothing budgeted, so it is overspent debt.
      await addAccount(ctx, { name: 'Visa', type: 'credit-card', balance: '900', date: '2026-10-01' });
      await addAccount(ctx, { name: 'Store Card', type: 'credit-card', balance: '400', date: '2026-10-01' });
      await assign(ctx, { month: MONTH, category: 'Visa', amount: '1000' });
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.skippedDebt.map((s) => [s.category, s.available])).toEqual([['Store Card', -400]]);
      const touched = (result.moves ?? []).flatMap((m) => [m.from, m.to]);
      expect(touched).not.toContain('Visa');
      expect(touched).not.toContain('Store Card');
      expect(result.otherLeftovers?.map((o) => o.category)).not.toContain('Visa');
      expect(cell(ctx, 'Visa')).toMatchObject({ budgeted: 1000, available: 100 });
      expect(cell(ctx, 'Store Card')).toMatchObject({ budgeted: 0, available: -400 });
      expect(result.covered.map((c) => c.category)).toEqual(['Gifts']);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('never changes Available to Budget', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      const before = availableToBudget(ctx);
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.moves?.length).toBeGreaterThan(0);
      expect(availableToBudget(ctx)).toBe(before);
      expect(result.availableToBudget).toBe(before);
      expect(result.summary).toContain(`${MONTH} then has`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('a dry run writes nothing, and the real run then makes the moves it showed', async () => {
    const { ctx, work, root } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      await ctx.budget.sync();
      const files = folderBytes(root);
      const undoBefore = (await readSidecar(ctx)).undo.length;
      const dry = await coverSpending(ctx, { from: MONTH, leftovers: true, dryRun: true });
      expect(dry.dryRun).toBe(true);
      expect(dry.summary).toContain('Dry run: would cover $70.00 of overspending in 2026-12 from leftovers:');
      expect(dry.summary).toContain('Nothing written.');
      expect(folderBytes(root)).toEqual(files);
      expect((await readSidecar(ctx)).undo).toHaveLength(undoBefore);
      expect(cell(ctx, 'Gifts')?.available).toBe(-70);
      const real = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(real.moves).toEqual(dry.moves);
      expect(real.covered).toEqual(dry.covered);
      expect(real.total).toBe(dry.total);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('is one undo batch, and one undo takes back every move', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      const before = everyCell(ctx);
      const undoBefore = (await readSidecar(ctx)).undo.length;
      await coverSpending(ctx, { from: MONTH, leftovers: true });
      const batches = (await readSidecar(ctx)).undo;
      expect(batches).toHaveLength(undoBefore + 1);
      expect(batches[0]).toMatchObject({ command: 'cover-spending' });
      expect(batches[0].actions).toHaveLength(2);
      await undo(ctx);
      const after = (await readSidecar(ctx)).undo;
      expect(after[0]).toMatchObject({ command: 'cover-spending', undone: true });
      expect(after.filter((b) => !b.undone)).toHaveLength(undoBefore);
      expect(everyCell(ctx)).toEqual(before);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('refuses a --to other than --from, and changes nothing', async () => {
    const { ctx, work, root } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      await ctx.budget.sync();
      const files = folderBytes(root);
      await expect(coverSpending(ctx, { from: '2026-11', to: MONTH, leftovers: true })).rejects.toThrow(
        '--leftovers covers one month, --from 2026-11: --to 2026-12 is another. Leave out --to, or give 2026-11.',
      );
      expect(folderBytes(root)).toEqual(files);
      expect((await coverSpending(ctx, { from: MONTH, to: MONTH, leftovers: true, dryRun: true })).from).toBe(MONTH);
      expect((await coverSpending(ctx, { from: MONTH, leftovers: true, dryRun: true })).to).toBe(MONTH);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('without the flag, covers from Available to Budget as before, with none of the new fields', async () => {
    const { ctx, work } = await setUpAgent();
    try {
      await spendingMonth(ctx);
      const before = availableToBudget(ctx) ?? 0;
      const result = await coverSpending(ctx, { from: MONTH, to: MONTH });
      expect(result).not.toHaveProperty('moves');
      expect(result).not.toHaveProperty('uncovered');
      expect(result).not.toHaveProperty('otherLeftovers');
      expect(result.covered).toEqual([
        {
          month: MONTH,
          categoryId: idOf(ctx, 'Gifts'),
          category: 'Gifts',
          overspent: 70,
          budgetedBefore: 0,
          budgetedAfter: 70,
        },
      ]);
      expect(result.total).toBe(70);
      expect(result.summary).toContain('Covered $70.00 of overspending from 2026-12 to 2026-12:');
      expect(cell(ctx, 'Eating Out')).toMatchObject({ budgeted: 100, available: 60 });
      expect(cell(ctx, 'Books')).toMatchObject({ budgeted: 50, available: 40 });
      expect(cell(ctx, 'Gifts')?.available).toBe(0);
      // Assigning 70 to Gifts takes 70 from Available to Budget: the one thing this path does that --leftovers does not.
      expect(availableToBudget(ctx)).toBe(before - 70);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('works in a budget whose money has no decimals, to the yen', async () => {
    const { ctx, work } = await setUpCurrency('JPY');
    try {
      expect(ctx.budget.view().currency.digits).toBe(0);
      await createGroup(ctx, { name: 'Treats' });
      await createCategory(ctx, { group: 'Treats', name: 'Snacks' });
      await createCategory(ctx, { group: 'Treats', name: 'Gifts' });
      await addAccount(ctx, { name: 'Wallet', type: 'cash', balance: '0', date: '2026-11-30' });
      await assign(ctx, { month: MONTH, category: 'Snacks', amount: '1000' });
      await addTransactions(ctx, {
        rows: [
          { account: 'Wallet', date: '2026-12-05', payee: 'Kiosk', category: 'Snacks', amount: '-400' },
          { account: 'Wallet', date: '2026-12-06', payee: 'Shrine', category: 'Gifts', amount: '-250' },
        ],
      });
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.moves?.map((m) => m.amount)).toEqual([250]);
      expect(result.total).toBe(250);
      expect(cell(ctx, 'Snacks')).toMatchObject({ budgeted: 750, available: 350 });
      expect(cell(ctx, 'Gifts')).toMatchObject({ budgeted: 250, available: 0 });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('works in a budget with three decimals, with no float drift in what is left', async () => {
    const { ctx, work } = await setUpCurrency('KWD');
    try {
      expect(ctx.budget.view().currency.digits).toBe(3);
      await createGroup(ctx, { name: 'Treats' });
      await createCategory(ctx, { group: 'Treats', name: 'Snacks' });
      await createCategory(ctx, { group: 'Treats', name: 'Books' });
      await createCategory(ctx, { group: 'Treats', name: 'Gifts' });
      await addAccount(ctx, { name: 'Wallet', type: 'cash', balance: '0', date: '2026-11-30' });
      await assign(ctx, { month: MONTH, category: 'Snacks', amount: '0.7' });
      await assign(ctx, { month: MONTH, category: 'Books', amount: '0.3' });
      await addTransactions(ctx, {
        rows: [
          { account: 'Wallet', date: '2026-12-05', payee: 'Kiosk', category: 'Snacks', amount: '-0.1' },
          { account: 'Wallet', date: '2026-12-06', payee: 'Page Turner', category: 'Books', amount: '-0.1' },
          { account: 'Wallet', date: '2026-12-07', payee: 'Gift Shop', category: 'Gifts', amount: '-0.7' },
        ],
      });
      const result = await coverSpending(ctx, { from: MONTH, leftovers: true });
      expect(result.moves?.map((m) => [m.from, m.amount])).toEqual([
        ['Snacks', 0.6],
        ['Books', 0.1],
      ]);
      expect(result.total).toBe(0.7);
      expect(cell(ctx, 'Books')?.available).toBe(0.1);
      expect(cell(ctx, 'Gifts')?.available).toBe(0);
      expect(cell(ctx, 'Snacks')).toMatchObject({ budgeted: 0.1, available: 0 });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

/** A new budget in `currency`, made the way `create-budget` makes one, opened for the agent commands. */
async function setUpCurrency(currency: string): Promise<{ ctx: AgentContext; work: string }> {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-cover-currency-'));
  const root = join(work, 'root');
  mkdirSync(join(root, 'YNAB'), { recursive: true });
  const state = join(work, 'state.json');
  const lines: string[] = [];
  await runCli(['create-budget', 'Household', '--currency', currency, '--state', state, '--folder', root], {
    out: (text) => lines.push(text),
  });
  const path = /at (\/YNAB\/\S+\.ynab4)/.exec(lines.join('\n'))?.[1] ?? '';
  const { env } = createNodeEnv({ state, folder: root });
  const budgets = createBudgets(env);
  const open = await budgets.open(path);
  const ctx: AgentContext = { budget: open, io: env.folder, watch: budgets.watch, now: () => new Date().toISOString() };
  return { ctx, work };
}
