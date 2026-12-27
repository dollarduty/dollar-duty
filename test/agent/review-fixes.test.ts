// What the math review of the agent commands found: each case failed before its fix. Temp copies of the Two fixture only.
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { join as pathJoin } from 'node:path';
import { createNodeEnv } from '../../src/adapters/node';
import { type AgentContext, budgetVersion, requireVersion } from '../../src/engine/agent';
import { assign } from '../../src/engine/agent/budget-write';
import { createCategory } from '../../src/engine/agent/categories-write';
import { accounts, categories, payeeHistory, transactions } from '../../src/engine/agent/read';
import { reconcile } from '../../src/engine/agent/reconcile';
import { runway } from '../../src/engine/agent/reports';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { addTransactions, categorize, editTransaction } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { createBudgets } from '../../src/engine/budget/session';
import { addAccountChange } from '../../src/engine/edit';
import { backupName } from '../../src/engine/sync';
import { BUDGET, setUpAgent } from './helpers';

const backupsIn = (root: string) =>
  readdirSync(join(root, 'YNAB', 'Two~D293CE43.ynab4')).filter((f) => f.startsWith('Backup_'));

describe('agent writes keep the budget’s backups', () => {
  it('a run of writes never deletes desktop’s older backups, and makes one backup of its own', async () => {
    const { ctx, root } = await setUpAgent();
    const folder = join(root, 'YNAB', 'Two~D293CE43.ynab4');
    // Setting up made a backup a moment ago, which the writes would reuse; clear it so they make their own.
    for (const name of backupsIn(root)) rmSync(join(folder, name));
    // Desktop's backups, 20 days apart over more than a year: desktop's own schedule keeps every one.
    const desktop = Array.from({ length: 25 }, (_, i) =>
      backupName(new Date(Date.now() - (i + 1) * 20 * 86_400_000), 'A', '11111111-2222-3333-4444-555555555555'),
    );
    for (const name of desktop) writeFileSync(join(folder, name), 'desktop backup');

    for (const amount of ['10', '20', '30']) await assign(ctx, { month: '2025-11', category: 'Groceries', amount });

    const after = backupsIn(root);
    expect(desktop.filter((name) => !after.includes(name))).toEqual([]);
    expect(after.length).toBe(desktop.length + 1);
  });
});

describe('reconcile takes a statement balance as printed', () => {
  it('a credit card’s statement balance is what is owed, as the screens take it', async () => {
    const { ctx } = await setUpAgent();
    const change = addAccountChange(
      { name: 'Visa', type: 'CreditCard', onBudget: true },
      '1234.56',
      '2025-11-01',
      ctx.budget.view().currency,
    );
    if (!change) throw new Error('no change');
    expect(ctx.budget.change(change).saved).toBe(true);
    expect(accounts(ctx).accounts.find((a) => a.name === 'Visa')?.cleared).toBe(-1234.56);

    const result = await reconcile(ctx, { account: 'Visa', balance: '1234.56', date: '2025-11-30', dryRun: true });
    expect(result.summary).not.toContain('2,469.12');
    expect(result.wouldReconcile).toBe(true);
  });
});

/** A second device of this app on the same budget folder, as another computer would be. */
async function otherDevice(root: string, work: string): Promise<AgentContext> {
  const { env } = createNodeEnv({ state: pathJoin(work, 'other-state.json'), folder: root });
  const budgets = createBudgets(env);
  const open = await budgets.open(BUDGET);
  return { budget: open, io: env.folder, watch: budgets.watch, now: () => new Date().toISOString() };
}

describe('a write refuses when the budget changed on another device', () => {
  it('a version read before another device’s change no longer passes', async () => {
    const { ctx, root, work } = await setUpAgent();
    const other = await otherDevice(root, work);
    const version = budgetVersion(ctx);
    expect(() => requireVersion(ctx, version)).not.toThrow();

    // This device's own write keeps the version good.
    await assign(ctx, { month: '2025-11', category: 'Groceries', amount: '15' });
    expect(() => requireVersion(ctx, version)).not.toThrow();

    await assign(other, { month: '2025-11', category: 'Fuel', amount: '5' });
    await ctx.budget.sync();
    expect(() => requireVersion(ctx, version)).toThrow(/changed on another device/);
    expect(() => requireVersion(ctx, budgetVersion(ctx))).not.toThrow();
  });

  it('a write the sync did not take fails, and leaves no undo batch', async () => {
    const { ctx } = await setUpAgent();
    const before = (await readSidecar(ctx)).undo.length;
    // The sync sets the edit aside, as it does when the budget can't take it now.
    let listener: Parameters<AgentContext['watch']>[0] = () => undefined;
    const refusing: AgentContext = {
      ...ctx,
      watch: (l) => {
        listener = l;
        return () => undefined;
      },
      budget: {
        ...ctx.budget,
        sync: async () => {
          await ctx.budget.sync();
          listener({
            budget: ctx.budget.path,
            told: [{ kind: 'not-sent', label: 'Assign', reason: 'the month is closed' }],
          });
        },
      },
    };
    await expect(assign(refusing, { month: '2025-11', category: 'Groceries', amount: '15' })).rejects.toThrow(
      /did not take this write/,
    );
    expect((await readSidecar(ctx)).undo.length).toBe(before);
  });
});

describe('undo never runs over a later edit, and can always be done again cleanly', () => {
  it('refuses when another device changed what the batch wrote', async () => {
    const { ctx, root, work } = await setUpAgent();
    const row = transactions(ctx, { payee: 'Corner Market' }).transactions[0];
    await categorize(ctx, { ids: [row.id], category: 'Fuel' });
    const other = await otherDevice(root, work);
    await categorize(other, { ids: [row.id], category: 'Groceries' });
    await ctx.budget.sync();
    await expect(undo(ctx)).rejects.toThrow(/changed since/);
    expect(transactions(ctx, { payee: 'Corner Market' }).transactions.find((t) => t.id === row.id)?.category).toBe(
      'Groceries',
    );
  });

  it('after undoing an import, the same rows import again', async () => {
    const { ctx } = await setUpAgent();
    const rows = [
      { account: 'Wallet', date: '2025-11-12', payee: 'Corner Market', category: 'Groceries', amount: '-9.99' },
    ];
    expect((await addTransactions(ctx, { rows })).added).toHaveLength(1);
    await undo(ctx);
    expect((await addTransactions(ctx, { rows })).added).toHaveLength(1);
  });

  it('a reconcile is undone after an import long enough to push it out of the budget’s history', async () => {
    const { ctx } = await setUpAgent();
    await reconcile(ctx, { account: 'Wallet', balance: '250.50', date: '2025-11-30' });
    const rows = Array.from({ length: 60 }, (_, i) => ({
      account: 'Savings',
      date: '2025-12-01',
      payee: 'Corner Market',
      category: 'Groceries',
      amount: `-${i + 1}.00`,
    }));
    await addTransactions(ctx, { rows });
    const sidecar = await readSidecar(ctx);
    const reconcileBatch = sidecar.undo.find((b) => b.command === 'reconcile');
    await undo(ctx, { batch: reconcileBatch?.id });
    expect(accounts(ctx).accounts.find((a) => a.name === 'Wallet')?.lastReconciled).toBeNull();
    expect(
      transactions(ctx, { account: 'Wallet' }).transactions.filter((t) => t.reconciled && t.date > '2025-08-16'),
    ).toEqual([]);
  });
});

describe('the rest of the review', () => {
  it('a reconciled transaction’s amount, date and cleared state are left to the person', async () => {
    const { ctx } = await setUpAgent();
    await reconcile(ctx, { account: 'Wallet', balance: '250.50', date: '2025-11-30' });
    const row = transactions(ctx).transactions.find((t) => t.reconciled);
    if (!row) throw new Error('the fixture has a reconciled transaction');
    await expect(editTransaction(ctx, { id: row.id, fields: { amount: '1.00' } })).rejects.toThrow(/reconciled/);
    await expect(editTransaction(ctx, { id: row.id, fields: { cleared: false } })).rejects.toThrow(/reconciled/);
    const memo = await editTransaction(ctx, { id: row.id, fields: { memo: 'checked' } });
    expect(memo.changed).toBe(true);
  });

  it('undoing a new category that now holds a transaction hides it instead of deleting it', async () => {
    const { ctx } = await setUpAgent();
    const made = await createCategory(ctx, { group: 'Everyday Expenses', name: 'Pets' });
    const row = transactions(ctx, { payee: 'Corner Market' }).transactions[0];
    await categorize(ctx, { ids: [row.id], category: 'Pets' });
    await undo(ctx, { batch: made.batch });
    const pets = categories(ctx).categories.find((c) => c.name.endsWith('Pets'));
    expect(pets?.hidden).toBe(true);
    expect(transactions(ctx).transactions.find((t) => t.id === row.id)?.categoryId).toBe(pets?.id);
  });

  it('runway counts whole months only', async () => {
    const { ctx } = await setUpAgent();
    const today = ctx.budget.view().today;
    await addTransactions(ctx, {
      rows: [{ account: 'Wallet', date: today, payee: 'Kiosk', category: 'Groceries', amount: '-4.00' }],
    });
    const months = runway(ctx).spendMonths;
    expect(months.length).toBeGreaterThan(0);
    expect(months.every((m) => m.month < today.slice(0, 7))).toBe(true);
  });

  it('a typical amount rounds as the budget does, and leaves transfers out', async () => {
    const { ctx } = await setUpAgent();
    await addTransactions(ctx, {
      rows: [
        { account: 'Wallet', date: '2025-12-02', payee: 'Kiosk', category: 'Groceries', amount: '-1.00' },
        { account: 'Wallet', date: '2025-12-03', payee: 'Kiosk', category: 'Groceries', amount: '-1.01' },
      ],
    });
    // The median of −1.00 and −1.01 is −1.005, which the budget rounds away from zero.
    expect(payeeHistory(ctx, { payee: 'Kiosk' }).typicalAmount).toBe(-1.01);
  });

  it('a row another computer imported is skipped here, and a bank id tells identical rows apart', async () => {
    const { ctx, root, work } = await setUpAgent();
    const other = await otherDevice(root, work);
    const coffee = { account: 'Wallet', date: '2025-12-05', payee: 'Cafe', category: 'Groceries', amount: '-3.50' };
    expect((await addTransactions(other, { rows: [coffee] })).added).toHaveLength(1);
    await ctx.budget.sync();
    expect((await addTransactions(ctx, { rows: [coffee] })).added).toHaveLength(0);

    const first = await addTransactions(ctx, { rows: [{ ...coffee, date: '2025-12-06', importId: 'REF-1' }] });
    const second = await addTransactions(ctx, { rows: [{ ...coffee, date: '2025-12-06', importId: 'REF-2' }] });
    expect(first.added).toHaveLength(1);
    expect(second.added).toHaveLength(1);
  });
});
