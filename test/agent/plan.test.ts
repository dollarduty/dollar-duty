// What the first real setup through the command line asked for: many writes as one plan, past overspending covered in one
// go, an opening balance worked out from today's, both sides of a transfer cleared, and the renames, closes and unhides.
// Temp copies of the Two fixture only.
import { STARTER_CATEGORIES } from '../../src/engine/edit';
import { describe, expect, it } from 'vitest';
import { type AgentContext, guide, newBudgetSettings } from '../../src/engine/agent';
import { addAccount, closeAccount, renameAccount, setOpeningBalance } from '../../src/engine/agent/accounts-write';
import { applyPlan } from '../../src/engine/agent/apply';
import { assign } from '../../src/engine/agent/budget-write';
import {
  createCategory,
  hideCategory,
  renameCategory,
  renameGroup,
  unhideCategory,
} from '../../src/engine/agent/categories-write';
import { coverSpending } from '../../src/engine/agent/cover';
import { accounts, budget, categories, transactions } from '../../src/engine/agent/read';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { addTransactions } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { newBudgetEntities } from '../../src/engine/sync';
import { folderBytes, setUpAgent } from './helpers';

const names = (ctx: AgentContext) => categories(ctx).categories.map((c) => c.name);
const balance = (ctx: AgentContext, name: string) => accounts(ctx).accounts.find((a) => a.name === name);
const cell = (ctx: AgentContext, month: string, name: string) =>
  budget(ctx, { month }).categories.find((c) => c.name === name);

const PLAN = [
  { do: 'create-group', name: 'Loans' },
  { do: 'create-category', group: 'Loans', name: 'Car EMI' },
  { do: 'hide-category', category: 'Fuel' },
  { do: 'assign', month: '2025-11', category: 'Car EMI', amount: '125' },
  { do: 'set-target', category: 'Car EMI', amount: '125', every: 'month' },
  { do: 'set-target', category: 'Car EMI', amount: '150', every: 'month' },
  {
    do: 'add-transactions',
    rows: [{ account: 'Wallet', date: '2025-11-20', payee: 'Lender', category: 'Car EMI', amount: '-125' }],
  },
];

describe('apply', () => {
  it('makes every step as one: one backup, one undo batch, later steps using earlier ones', async () => {
    const { ctx } = await setUpAgent();
    const before = (await readSidecar(ctx)).undo.length;
    const result = await applyPlan(ctx, { steps: PLAN });
    expect(result.steps.map((s) => s.changed)).toEqual(PLAN.map(() => true));
    expect(result.backup?.file).toMatch(/^Backup_/);
    expect((await readSidecar(ctx)).undo).toHaveLength(before + 1);
    expect(cell(ctx, '2025-11', 'Car EMI')).toMatchObject({ budgeted: 125, activity: -125, available: 0 });
    expect(categories(ctx).categories.find((c) => c.name.endsWith('Fuel'))?.hidden).toBe(true);
    const id = categories(ctx).categories.find((c) => c.name === 'Car EMI')?.id ?? '';
    expect(ctx.budget.view().targets[id]).toMatchObject({ amount: 150 });
    // It went up: nothing waits on this device.
    await ctx.budget.sync();
    expect(cell(ctx, '2025-11', 'Car EMI')?.available).toBe(0);

    await undo(ctx);
    expect(names(ctx)).not.toContain('Car EMI');
    expect(names(ctx)).toContain('Fuel');
    expect(ctx.budget.view().groups.some((g) => g.name === 'Loans')).toBe(false);
    expect(ctx.budget.view().targets[id]).toBeUndefined();
    expect(transactions(ctx, { payee: 'Lender' }).count).toBe(0);
    // The rows it added can be added again.
    expect(
      (
        await addTransactions(ctx, {
          rows: [{ account: 'Wallet', date: '2025-11-20', payee: 'Lender', amount: '-125' }],
        })
      ).added,
    ).toHaveLength(1);
  });

  it('a step that can’t be made leaves the budget and this device as they were', async () => {
    const { ctx, root } = await setUpAgent();
    await ctx.budget.sync();
    const [files, view] = [folderBytes(root), names(ctx)];
    await expect(
      applyPlan(ctx, { steps: [...PLAN, { do: 'assign', month: '2025-11', category: 'Nowhere', amount: '1' }] }),
    ).rejects.toThrow(/Step 8 \(assign\): Category not found: Nowhere.*Nothing was written/);
    expect(names(ctx)).toEqual(view);
    await ctx.budget.sync();
    expect(names(ctx)).toEqual(view);
    expect(folderBytes(root)).toEqual(files);
  });

  it('a dry run works the whole plan out and writes nothing, now or at the next sync', async () => {
    const { ctx, root } = await setUpAgent();
    await ctx.budget.sync();
    const files = folderBytes(root);
    const result = await applyPlan(ctx, { steps: PLAN, dryRun: true });
    expect(result.summary).toContain('Dry run: all 7 steps would work');
    expect(result.steps.every((s) => s.id === undefined)).toBe(true);
    await ctx.budget.sync();
    expect(folderBytes(root)).toEqual(files);
  });

  it('no sync starts while a plan is being worked out', async () => {
    const { ctx } = await setUpAgent();
    let during: string[] = [];
    let synced: Promise<void> | undefined;
    await ctx.budget.draft(async () => {
      ctx.budget.change({ addGroup: { name: 'Half' } });
      synced = ctx.budget.sync();
      await new Promise((r) => setTimeout(r, 50));
      during = ctx.budget
        .ledger()
        .groups.filter((g) => g.name === 'Half')
        .map((g) => ctx.budget.ledger().records().get(g.id)?.revision ?? '');
    }, false);
    await synced;
    expect(during).toHaveLength(1);
    expect(ctx.budget.view().groups.some((g) => g.name === 'Half')).toBe(false);
  });

  it('says which field or step it doesn’t know before anything is worked out', async () => {
    const { ctx } = await setUpAgent();
    await expect(
      applyPlan(ctx, { steps: [{ do: 'assign', month: '2025-11', categry: 'Fuel', amount: 1 }] }),
    ).rejects.toThrow(/Step 1 \(assign\): no field “categry”/);
    await expect(applyPlan(ctx, { steps: [{ do: 'delete-category', category: 'Fuel' }] })).rejects.toThrow(
      /“do” must be one of/,
    );
    await expect(applyPlan(ctx, { steps: [{ do: 'assign', month: '2025-11', category: 'Fuel' }] })).rejects.toThrow(
      /missing amount/,
    );
    await expect(
      addTransactions(ctx, {
        rows: [{ account: 'Wallet', date: '2025-11-20', amount: '-1', transfer_to: 'Savings' } as never],
      }),
    ).rejects.toThrow(/Row 1: a transaction has no field “transfer_to”/);
  });
});

describe('cover-spending', () => {
  it('brings every overspent category to 0 month by month, in one undo batch, and leaves money left alone', async () => {
    const { ctx } = await setUpAgent();
    expect(cell(ctx, '2025-09', 'Fuel')?.available).toBe(-30.75);
    const groceries = cell(ctx, '2025-11', 'Groceries');
    const dry = await coverSpending(ctx, { from: '2025-08', to: '2025-11', dryRun: true });
    expect(cell(ctx, '2025-09', 'Fuel')?.available).toBe(-30.75);
    const result = await coverSpending(ctx, { from: '2025-08', to: '2025-11' });
    expect(result.covered).toEqual(dry.covered);
    expect(result.availableToBudget).toBe(dry.availableToBudget);
    for (const month of ['2025-08', '2025-09', '2025-10', '2025-11'])
      expect(budget(ctx, { month }).overspending).toEqual([]);
    expect(cell(ctx, '2025-11', 'Groceries')).toEqual(groceries);
    expect((await coverSpending(ctx, { from: '2025-08', to: '2025-11' })).changed).toBe(false);
    await undo(ctx);
    expect(cell(ctx, '2025-09', 'Fuel')?.available).toBe(-30.75);
  });

  it('leaves the debt an account came with', async () => {
    const { ctx } = await setUpAgent();
    await addAccount(ctx, { name: 'Visa', type: 'credit-card', balance: '900', date: '2025-10-01' });
    const result = await coverSpending(ctx, { from: '2025-10', to: '2025-11' });
    expect(result.covered.some((c) => c.category === 'Visa')).toBe(false);
    expect(result.skippedDebt.length).toBeGreaterThan(0);
  });
});

describe('set-opening-balance', () => {
  it('works out the opening balance from a later one, for money held and money owed', async () => {
    const { ctx } = await setUpAgent();
    await applyPlan(ctx, {
      steps: [
        { do: 'add-account', name: 'Bank', type: 'savings', date: '2025-10-31' },
        { do: 'add-account', name: 'Visa', type: 'credit-card', date: '2025-10-31' },
        {
          do: 'add-transactions',
          rows: [
            { account: 'Bank', date: '2025-11-02', amount: '-250.10', payee: 'Shop' },
            { account: 'Bank', date: '2025-11-30', amount: '-1000', payee: 'Later' },
            { account: 'Visa', date: '2025-11-02', amount: '-40', payee: 'Shop' },
          ],
        },
      ],
    });
    await applyPlan(ctx, {
      steps: [
        { do: 'set-opening-balance', account: 'Bank', balance: 749.9, date: '2025-11-15' },
        { do: 'set-opening-balance', account: 'Visa', balance: '100', date: '2025-11-15' },
      ],
    });
    expect(balance(ctx, 'Bank')?.working).toBe(-250.1);
    expect(transactions(ctx, { account: 'Bank', payee: 'Starting Balance' }).transactions[0].amount).toBe(1000);
    expect(transactions(ctx, { account: 'Visa', payee: 'Starting Balance' }).transactions[0].amount).toBe(-60);
    expect(balance(ctx, 'Visa')?.working).toBe(-100);
    await expect(setOpeningBalance(ctx, { account: 'Bank', balance: '-900', date: '2025-11-15' })).rejects.toThrow(
      /missing or entered twice/,
    );
    await undo(ctx);
    expect(transactions(ctx, { account: 'Bank', payee: 'Starting Balance' }).transactions[0].amount).toBe(0);
    await undo(ctx);
    expect(balance(ctx, 'Bank')).toBeUndefined();
    const together = [
      { do: 'add-account', name: 'Bank', type: 'savings', date: '2025-10-31' },
      { do: 'set-opening-balance', account: 'Bank', balance: '5' },
    ];
    await expect(applyPlan(ctx, { steps: together })).rejects.toThrow(/second plan/);
  });
});

describe('transfers', () => {
  it('are cleared on both sides when the row is cleared, unless told not to', async () => {
    const { ctx } = await setUpAgent();
    const row = { account: 'Wallet', amount: '-10', transferTo: 'Savings', cleared: true };
    await addTransactions(ctx, {
      rows: [
        { ...row, date: '2025-11-21' },
        { ...row, date: '2025-11-22', transferCleared: false },
        { ...row, date: '2025-11-23', cleared: false },
      ],
    });
    const other = (date: string) =>
      transactions(ctx, { account: 'Savings', from: date, to: date }).transactions.map((t) => t.cleared);
    expect([other('2025-11-21'), other('2025-11-22'), other('2025-11-23')]).toEqual([[true], [false], [false]]);
    await undo(ctx);
    expect(other('2025-11-21')).toEqual([]);
  });
});

describe('the guide’s loan recipes', () => {
  // The JSON as the guide prints it, so what it tells an assistant to write is what is checked.
  const blocks = [...guide().guide.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));

  it('a payout with fees held back, then an EMI, leave the loan owing what the lender says', async () => {
    const { ctx } = await setUpAgent();
    const income = categories(ctx).categories.find((c) => c.income)?.id ?? '';
    const [payout, emi] = blocks.slice(-2);
    await applyPlan(ctx, {
      steps: [
        { do: 'add-account', name: 'Car Loan', type: 'loan', balance: '0', date: '2026-07-31' },
        { do: 'create-category', group: 'Everyday Expenses', name: 'Car EMI' },
      ],
    });
    const savings = balance(ctx, 'Savings')?.working ?? 0;
    await addTransactions(ctx, {
      rows: payout.map((r: { category?: string }) => (r.category ? { ...r, category: income } : r)),
    });
    expect(balance(ctx, 'Car Loan')).toMatchObject({ onBudget: false, working: -100000, cleared: -100000 });
    expect(balance(ctx, 'Savings')?.working).toBe(savings + 98000);
    expect(transactions(ctx, { account: 'Savings', from: '2026-08-01' }).transactions[0]).toMatchObject({
      amount: 98000,
      categoryId: income,
      cleared: true,
    });

    await addTransactions(ctx, { rows: emi });
    expect(balance(ctx, 'Car Loan')).toMatchObject({ working: -91000, cleared: -91000 });
    expect(balance(ctx, 'Savings')?.working).toBe(savings + 98000 - 12500);
    expect(cell(ctx, '2026-09', 'Car EMI')?.activity).toBe(-12500);
  });

  it('its plan and its rows have only fields the commands know', async () => {
    const { ctx } = await setUpAgent();
    const [plan, rows] = blocks;
    await applyPlan(ctx, {
      steps: [
        { do: 'add-account', name: 'Visa', type: 'credit-card' },
        { do: 'create-category', group: 'Everyday Expenses', name: 'Clothing 2' },
      ],
    });
    const known = new Set(names(ctx));
    const steps = plan.steps.filter(
      (s: { category?: string; do: string }) => s.do !== 'hide-category' || known.has(s.category ?? ''),
    );
    await applyPlan(ctx, { steps });
    const has = (c?: string) => (c && !known.has(c) ? 'Groceries' : c);
    const fitted = rows.map((r: { category?: string; splits?: { category?: string }[] }) => ({
      ...r,
      ...(r.category && { category: has(r.category) }),
      ...(r.splits && { splits: r.splits.map((l) => ({ ...l, category: has(l.category) })) }),
    }));
    expect((await addTransactions(ctx, { rows: fitted })).added).toHaveLength(3);
  });
});

describe('renaming, closing and showing again', () => {
  it('each does it, says when there is nothing to do, and undoes', async () => {
    const { ctx } = await setUpAgent();
    await renameCategory(ctx, { category: 'Fuel', name: 'Petrol' });
    expect(names(ctx)).toContain('Petrol');
    const undone = await undo(ctx);
    expect(undone.actions).toMatchObject([{ applied: true }]);
    expect(names(ctx)).toContain('Fuel');

    await renameGroup(ctx, { group: 'Everyday Expenses', name: 'Daily' });
    expect(ctx.budget.view().groups.some((g) => g.name === 'Daily')).toBe(true);
    await undo(ctx);
    expect(ctx.budget.view().groups.some((g) => g.name === 'Everyday Expenses')).toBe(true);

    await renameAccount(ctx, { account: 'Wallet', name: 'Cash' });
    expect(balance(ctx, 'Cash')).toBeDefined();
    await undo(ctx);
    await expect(renameAccount(ctx, { account: 'Wallet', name: 'savings' })).rejects.toThrow(/already exists/);

    const closed = await closeAccount(ctx, { account: 'Wallet' });
    expect(closed.summary).toContain('which stays in the budget');
    expect(ctx.budget.view().hiddenAccounts.some((a) => a.name === 'Wallet')).toBe(true);
    expect((await closeAccount(ctx, { account: 'Wallet' })).changed).toBe(false);
    await closeAccount(ctx, { account: 'Wallet', reopen: true });
    expect(ctx.budget.view().accounts.some((a) => a.name === 'Wallet')).toBe(true);

    await hideCategory(ctx, { category: 'Fuel' });
    await expect(renameCategory(ctx, { category: 'Fuel', name: 'Petrol' })).rejects.toThrow(/hidden/);
    await unhideCategory(ctx, { category: 'Fuel' });
    expect(categories(ctx).categories.find((c) => c.name === 'Fuel')).toMatchObject({
      group: 'Everyday Expenses',
      hidden: false,
    });
    expect((await unhideCategory(ctx, { category: 'Fuel' })).changed).toBe(false);
    await undo(ctx);
    expect(ctx.budget.view().categories.some((c) => c.name === 'Fuel')).toBe(false);
  });

  it('a category can’t come back beside another of its name', async () => {
    const { ctx } = await setUpAgent();
    await hideCategory(ctx, { category: 'Fuel' });
    await createCategory(ctx, { group: 'Everyday Expenses', name: 'Fuel' });
    const hidden = ctx.budget.view().hiddenCategories.find((c) => c.name.endsWith('Fuel'));
    await expect(unhideCategory(ctx, { category: hidden?.id ?? '' })).rejects.toThrow(
      /already has a category of that name/,
    );
    await assign(ctx, {
      month: '2025-11',
      category: ctx.budget.view().categories.find((c) => c.name === 'Fuel')?.id ?? '',
      amount: '1',
    });
  });
});

describe('a budget an agent makes', () => {
  it('starts with the app’s categories, whatever its currency', () => {
    for (const currency of ['INR', 'USD']) {
      const names = [
        ...newBudgetEntities(newBudgetSettings({ currency, language: 'en-US' }), '2026-12').entities.values(),
      ].map((e) => e.name);
      expect(names).toEqual(
        expect.arrayContaining(STARTER_CATEGORIES.flatMap(([group, categories]) => [group, ...categories])),
      );
      expect(names).not.toContain('Student Loan');
    }
    expect(newBudgetSettings({ currency: 'INR', language: 'en-US' }).currencyLocale).toBe('hi_IN');
  });
});
