// Agent commands on a temp copy of the Two fixture: every read, write, reconcile, statement, report and guide command.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guide } from '../../src/engine/agent';
import { assign, moveMoney } from '../../src/engine/agent/budget-write';
import { createCategory, createGroup, hideCategory, renamePayee } from '../../src/engine/agent/categories-write';
import {
  accounts,
  budget,
  categories,
  needsCategoryCommand as needsCategory,
  payeeHistory,
  transactions,
} from '../../src/engine/agent/read';
import { reconcile } from '../../src/engine/agent/reconcile';
import { goals, runway, spending, upcoming } from '../../src/engine/agent/reports';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { diffStatement } from '../../src/engine/agent/statement';
import { setTarget } from '../../src/engine/agent/targets-write';
import { addTransactions, categorize, editTransaction } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { folderBytes, setUpAgent } from './helpers';

describe('agent read commands', () => {
  it('lists accounts with cleared, uncleared and working balances, on budget and closed flags', async () => {
    const { ctx } = await setUpAgent();
    const result = accounts(ctx);
    const wallet = result.accounts.find((a) => a.name === 'Wallet');
    expect(wallet).toMatchObject({ onBudget: true, closed: false, working: -40.3, cleared: 250.5, uncleared: -290.8 });
    expect(result.accounts.map((a) => a.name)).toEqual(['Test Account', 'Savings', 'Wallet']);
    expect(result.summary).toContain('$250.50');
  });

  it('filters transactions by account, category, payee, date, text and uncategorized, with ids', async () => {
    const { ctx } = await setUpAgent();
    const all = transactions(ctx);
    expect(all.count).toBe(9);
    expect(all.transactions.every((t) => t.id.length > 0)).toBe(true);

    const wallet = transactions(ctx, { account: 'Wallet' });
    expect(wallet.count).toBe(3);
    expect(wallet.transactions.every((t) => t.account === 'Wallet')).toBe(true);

    const groceries = transactions(ctx, { category: 'Groceries' });
    expect(groceries.count).toBe(3);
    expect(groceries.transactions.every((t) => t.categoryId === 'A16')).toBe(true);

    const corner = transactions(ctx, { payee: 'Corner Market' });
    expect(corner.count).toBe(3);
    expect(corner.transactions[0]).toMatchObject({ amount: -210.05, category: 'Groceries', cleared: false });

    const october = transactions(ctx, { from: '2025-10-01', to: '2025-10-31' });
    expect(october.count).toBe(3);

    const cafe = transactions(ctx, { text: 'cafe' });
    expect(cafe.count).toBe(1);
    expect(cafe.transactions[0].payee).toBe('Cafe');

    const uncat = transactions(ctx, { uncategorized: true });
    expect(uncat.count).toBe(1);
    expect(uncat.transactions[0].payee).toBe('Cafe');
  });

  it('shows a month budget with budgeted, activity, available, To be Budgeted and overspending', async () => {
    const { ctx } = await setUpAgent();
    const nov = budget(ctx, { month: '2025-11' });
    expect(nov.month).toBe('2025-11');
    expect(nov.availableToBudget).toBe(nov.toBeBudgeted);
    expect(nov.availableToBudget).toBeCloseTo(271.6, 2);
    const groceries = nov.categories.find((c) => c.name === 'Groceries');
    expect(groceries).toMatchObject({ budgeted: 0, activity: -210.05, available: 452.65 });
    expect(nov.groups.some((g) => g.name === 'Everyday Expenses' && g.id === 'A15')).toBe(true);

    const sep = budget(ctx, { month: '2025-09' });
    expect(sep.overspending.some((o) => o.category === 'Fuel' && o.available === -30.75)).toBe(true);
    expect(sep.summary).toContain('Fuel');
  });

  it('lists groups and categories with ids, hidden flagged', async () => {
    const { ctx } = await setUpAgent();
    const result = categories(ctx);
    expect(result.categories.find((c) => c.name === 'Groceries')).toMatchObject({
      id: 'A16',
      group: 'Everyday Expenses',
      hidden: false,
    });
    expect(result.groups.find((g) => g.name === 'Everyday Expenses')?.categories.some((c) => c.id === 'A16')).toBe(
      true,
    );
    expect(result.summary).toContain('Groceries [A16]');
  });

  it('shows payee history: usual category, typical amount, count and last date', async () => {
    const { ctx } = await setUpAgent();
    const result = payeeHistory(ctx, { payee: 'Corner Market' });
    expect(result.count).toBe(3);
    expect(result.usualCategory).toMatchObject({ id: 'A16', name: 'Groceries', count: 3 });
    expect(result.typicalAmount).toBe(-123.45);
    expect(result.lastDate).toBe('2025-11-02');
    expect(result.summary).toContain('Corner Market');
  });

  it('lists rows needing a category, excluding off-budget and transfers', async () => {
    const { ctx } = await setUpAgent();
    const result = needsCategory(ctx);
    expect(result.count).toBe(1);
    expect(result.rows[0]).toMatchObject({ payee: 'Cafe', amount: -12.9, categoryId: null });
  });
});

describe('agent write commands', () => {
  it('add-transactions: identical same-day rows both stay, a second run adds nothing, and duplicates are flagged', async () => {
    const { ctx, root } = await setUpAgent();
    const rows = [
      {
        account: 'Wallet',
        date: '2025-11-10',
        payee: 'Corner Market',
        category: 'Groceries',
        amount: '-12.34',
        memo: 'one',
      },
      {
        account: 'Wallet',
        date: '2025-11-10',
        payee: 'Corner Market',
        category: 'Groceries',
        amount: '-12.34',
        memo: 'two',
      },
    ];
    const first = await addTransactions(ctx, { rows });
    expect(first.added).toHaveLength(2);
    expect(first.skipped).toEqual([]);
    expect(first.batch).toMatch(/^batch-/);
    expect(first.backup?.file).toMatch(/^Backup_.*\.y4backup$/);
    expect(existsSync(join(root, 'YNAB', 'Two~D293CE43.ynab4', first.backup?.file ?? ''))).toBe(true);

    const sameDay = transactions(ctx, {
      account: 'Wallet',
      text: 'Corner Market',
      from: '2025-11-10',
      to: '2025-11-10',
    });
    expect(sameDay.transactions.filter((t) => t.amount === -12.34)).toHaveLength(2);

    const second = await addTransactions(ctx, { rows });
    expect(second.added).toEqual([]);
    expect(second.skipped).toHaveLength(2);
    expect(second.skipped.every((s) => s.reason.includes('already imported'))).toBe(true);
    expect(
      transactions(ctx, { account: 'Wallet', from: '2025-11-10', to: '2025-11-10' }).transactions.filter(
        (t) => t.amount === -12.34,
      ),
    ).toHaveLength(2);
    expect(Object.keys((await readSidecar(ctx)).imports)).toHaveLength(2);

    const dupRows = [
      { account: 'Wallet', date: '2025-11-04', payee: 'Corner Market', category: 'Groceries', amount: '-210.05' },
    ];
    const withDup = await addTransactions(ctx, { rows: dupRows });
    expect(withDup.added).toHaveLength(1);
    expect(withDup.possibleDuplicates).toHaveLength(1);
    expect(withDup.possibleDuplicates[0].matches[0]).toMatchObject({
      date: '2025-11-02',
      payee: 'Corner Market',
      amount: -210.05,
    });
    expect(withDup.summary).toContain('possible duplicate');
  });

  it('add-transactions supports splits, transfers and a new payee', async () => {
    const { ctx } = await setUpAgent();
    const result = await addTransactions(ctx, {
      rows: [
        {
          account: 'Wallet',
          date: '2025-11-15',
          payee: 'Split Shop',
          amount: '-30',
          splits: [
            { category: 'Groceries', amount: '-20', memo: 'food' },
            { category: 'Fuel', amount: '-10' },
          ],
        },
        { account: 'Savings', date: '2025-11-16', amount: '-50', transferTo: 'Wallet' },
        { account: 'Wallet', date: '2025-11-17', payee: 'Brand New Shop', category: 'Groceries', amount: '-5' },
      ],
    });
    expect(result.added).toHaveLength(3);
    const split = transactions(ctx, { text: 'Split Shop' });
    expect(split.transactions).toHaveLength(1);
    expect(split.transactions[0].split).toBe(true);
    expect(split.transactions[0].lines?.map((l) => l.category)).toEqual(['Groceries', 'Fuel']);
    expect(split.transactions[0].lines?.map((l) => l.amount)).toEqual([-20, -10]);

    const transfer = transactions(ctx, { account: 'Savings', from: '2025-11-16', to: '2025-11-16' });
    expect(transfer.transactions).toHaveLength(1);
    expect(transfer.transactions[0]).toMatchObject({ amount: -50, transferTo: 'Wallet', categoryId: null });
    const partner = transactions(ctx, { account: 'Wallet', from: '2025-11-16', to: '2025-11-16' });
    expect(partner.transactions[0]).toMatchObject({ amount: 50, transferTo: 'Savings', categoryId: null });

    const newPayee = transactions(ctx, { text: 'Brand New Shop' });
    expect(newPayee.count).toBe(1);
    expect(newPayee.transactions[0]).toMatchObject({ payee: 'Brand New Shop', amount: -5, category: 'Groceries' });
  });

  it('dry-run writes nothing: the budget folder is byte-identical before and after', async () => {
    const { ctx, root } = await setUpAgent();
    const before = folderBytes(root);
    const result = await addTransactions(ctx, {
      rows: [{ account: 'Wallet', date: '2025-11-20', payee: 'Corner Market', category: 'Groceries', amount: '-9.99' }],
      dryRun: true,
    });
    expect(result.dryRun).toBe(true);
    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({ status: 'would-add', amount: -9.99 });
    expect(folderBytes(root)).toEqual(before);
    expect(transactions(ctx, { text: 'Corner Market', from: '2025-11-20', to: '2025-11-20' }).count).toBe(0);
  });

  it('edit and categorize update a transaction, and undo restores it', async () => {
    const { ctx } = await setUpAgent();
    const corner = transactions(ctx, { payee: 'Corner Market' }).transactions[0];
    const edited = await editTransaction(ctx, {
      id: corner.id,
      fields: { amount: '-211.05', memo: 'edited', category: 'Restaurants' },
    });
    expect(edited.changed).toBe(true);
    expect(edited.changes.map((c) => c.field)).toEqual(expect.arrayContaining(['amount', 'categoryId', 'memo']));
    const afterEdit = transactions(ctx, { text: 'edited' }).transactions[0];
    expect(afterEdit).toMatchObject({ id: corner.id, amount: -211.05, memo: 'edited', category: 'Restaurants' });
    const undoEdit = await undo(ctx);
    expect(undoEdit.actions.every((a) => a.applied)).toBe(true);
    const restored = transactions(ctx, { text: 'Corner Market' }).transactions.find((t) => t.id === corner.id);
    expect(restored).toMatchObject({ amount: -210.05, category: 'Groceries', memo: '' });

    const uncat = needsCategory(ctx).rows[0];
    const categorized = await categorize(ctx, { ids: [uncat.id], category: 'Groceries' });
    expect(categorized.changed).toHaveLength(1);
    expect(transactions(ctx, { text: 'Cafe' }).transactions[0]).toMatchObject({
      category: 'Groceries',
      categoryId: 'A16',
    });
    await undo(ctx);
    expect(transactions(ctx, { text: 'Cafe' }).transactions[0]).toMatchObject({ categoryId: null });
  });

  it('assign, move-money and undo restore the budget numbers', async () => {
    const { ctx } = await setUpAgent();
    const assigned = await assign(ctx, { month: '2025-11', category: 'Groceries', amount: '100' });
    expect(assigned).toMatchObject({ before: 0, after: 100, changed: true });
    expect(budget(ctx, { month: '2025-11' }).categories.find((c) => c.name === 'Groceries')?.budgeted).toBe(100);

    const moved = await moveMoney(ctx, { month: '2025-11', from: 'Groceries', to: 'Fuel', amount: '25' });
    expect(moved.from).toMatchObject({ before: 100, after: 75 });
    expect(moved.to).toMatchObject({ before: 0, after: 25 });
    expect(budget(ctx, { month: '2025-11' }).categories.find((c) => c.name === 'Fuel')?.budgeted).toBe(25);

    await undo(ctx);
    let month = budget(ctx, { month: '2025-11' });
    expect(month.categories.find((c) => c.name === 'Groceries')?.budgeted).toBe(100);
    expect(month.categories.find((c) => c.name === 'Fuel')?.budgeted).toBe(0);

    await undo(ctx);
    month = budget(ctx, { month: '2025-11' });
    expect(month.categories.find((c) => c.name === 'Groceries')?.budgeted).toBe(0);

    const future = await assign(ctx, { month: '2027-06', category: 'Groceries', amount: '40' });
    expect(future.after).toBe(40);
    expect(budget(ctx, { month: '2027-06' }).categories.find((c) => c.name === 'Groceries')?.budgeted).toBe(40);
  });

  it('create-group, create-category, hide-category and rename-payee work; a hidden category keeps its transactions', async () => {
    const { ctx } = await setUpAgent();
    const group = await createGroup(ctx, { name: 'New Group' });
    expect(group.changed).toBe(true);
    expect(categories(ctx).groups.some((g) => g.name === 'New Group' && g.id === group.id)).toBe(true);

    const cat = await createCategory(ctx, { group: 'New Group', name: 'New Category' });
    expect(cat.changed).toBe(true);
    expect(categories(ctx).categories.find((c) => c.id === cat.id)).toMatchObject({
      name: 'New Category',
      hidden: false,
    });

    const hidden = await hideCategory(ctx, { category: 'Groceries' });
    expect(hidden).toMatchObject({ changed: true, transactions: 3 });
    const cats = categories(ctx);
    expect(cats.categories.find((c) => c.id === 'A16')?.hidden).toBe(true);
    expect(
      cats.groups.find((g) => g.name === 'Hidden Categories')?.categories.some((c) => c.id === 'A16' && c.hidden),
    ).toBe(true);
    const still = transactions(ctx, { category: 'Groceries' });
    expect(still.count).toBe(3);
    expect(still.transactions.every((t) => t.categoryId === 'A16')).toBe(true);
    expect(budget(ctx, { month: '2025-11' }).categories.find((c) => c.id === 'A16')?.available).toBe(452.65);

    const renamed = await renamePayee(ctx, { old: 'Cafe', new: 'Cafe Renamed' });
    expect(renamed.changed).toBe(true);
    expect(transactions(ctx, { text: 'Cafe Renamed' }).count).toBe(1);
  });

  it('set-target sets and removes a target, and goals reports the target against actual', async () => {
    const { ctx } = await setUpAgent();
    expect(goals(ctx).goals).toEqual([]);
    const set = await setTarget(ctx, { category: 'Groceries', every: 'month', amount: '200' });
    expect(set.changed).toBe(true);
    const g = goals(ctx);
    expect(g.goals).toHaveLength(1);
    expect(g.goals[0]).toMatchObject({ categoryId: 'A16', category: 'Groceries' });
    expect(g.goals[0].target).toContain('$200.00');
    expect(g.goals[0].progress).toMatchObject({ state: 'underfunded', need: 200, underfunded: 200 });
    await undo(ctx);
    expect(goals(ctx).goals).toEqual([]);
  });
});

describe('reconcile and statements', () => {
  it('reconciles with a difference without writing, including likely causes and uncleared rows', async () => {
    const { ctx } = await setUpAgent();
    const result = await reconcile(ctx, { account: 'Wallet', balance: '40.45', date: '2025-11-30' });
    expect(result.balanced).toBe(false);
    expect(result.reconciled).toBe(false);
    expect(result.difference).toBeCloseTo(-210.05, 2);
    expect(result.uncleared).toHaveLength(2);
    expect(
      result.causes.some((c) => c.kind === 'single' && c.transactionIds[0] === 'ACF23E05-2A07-468A-7153-4EC57069EB1B'),
    ).toBe(true);
    expect(result.adjustment).toBeNull();
    expect(accounts(ctx).accounts.find((a) => a.name === 'Wallet')?.lastReconciled).toBeNull();
  });

  it('reconciles when the difference is zero, and undo restores the reconciled state', async () => {
    const { ctx } = await setUpAgent();
    const before = accounts(ctx).accounts.find((a) => a.name === 'Wallet');
    const result = await reconcile(ctx, { account: 'Wallet', balance: '250.50', date: '2025-11-30' });
    expect(result).toMatchObject({ balanced: true, reconciled: true, difference: 0 });
    const after = accounts(ctx).accounts.find((a) => a.name === 'Wallet');
    expect(after).toMatchObject({ lastReconciled: '2025-11-30', cleared: 250.5 });
    expect(after?.reconciled).toBe(250.5);
    expect(after?.cleared).toBe(before?.cleared);

    const undone = await undo(ctx);
    expect(undone.actions.every((a) => a.applied)).toBe(true);
    const restored = accounts(ctx).accounts.find((a) => a.name === 'Wallet');
    expect(restored?.lastReconciled).toBeNull();
    expect(restored?.reconciled).toBe(before?.reconciled);
    expect(restored?.cleared).toBe(before?.cleared);
  });

  it('adds a reconciliation adjustment only with --adjust, never in a spending category, and undo removes it', async () => {
    const { ctx } = await setUpAgent();
    const beforeCount = transactions(ctx).count;
    const result = await reconcile(ctx, { account: 'Wallet', balance: '200', date: '2025-11-30', adjust: true });
    expect(result.adjusted).toBe(true);
    expect(result.adjustment).toMatchObject({ amount: -50.5, payee: 'Reconciliation Balance Adjustment' });
    const adjustment = transactions(ctx, { account: 'Wallet', text: 'Reconciliation Balance Adjustment' })
      .transactions[0];
    expect(adjustment).toMatchObject({
      amount: -50.5,
      cleared: true,
      reconciled: true,
      categoryId: result.adjustment?.categoryId,
    });
    const spendingCategoryIds = new Set(
      categories(ctx)
        .categories.filter((c) => !c.income && !c.hidden)
        .map((c) => c.id),
    );
    expect(spendingCategoryIds.has(adjustment.categoryId ?? '')).toBe(false);
    expect(transactions(ctx).count).toBe(beforeCount + 1);

    await undo(ctx);
    expect(transactions(ctx, { text: 'Reconciliation Balance Adjustment' }).count).toBe(0);
    expect(accounts(ctx).accounts.find((a) => a.name === 'Wallet')?.lastReconciled).toBeNull();
  });

  it('diff-statement finds a missing row and a duplicate, checks balances, and writes no transactions', async () => {
    const { ctx } = await setUpAgent();
    const beforeCount = transactions(ctx).count;
    const result = await diffStatement(ctx, {
      account: 'Wallet',
      fileName: 'statement.json',
      text: JSON.stringify({
        openingBalance: '250.50',
        closingBalance: '30.45',
        rows: [
          { date: '2025-11-02', payee: 'Corner Market', amount: '-210.05' },
          { date: '2025-11-10', payee: 'New Shop', amount: '-10.00' },
        ],
      }),
    });
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0]).toMatchObject({
      payee: 'Corner Market',
      existingId: 'ACF23E05-2A07-468A-7153-4EC57069EB1B',
    });
    expect(result.missing).toHaveLength(1);
    expect(result.missing[0]).toMatchObject({ payee: 'New Shop', amount: -10 });
    expect(result.amountMismatches).toEqual([]);
    expect(result.wrongAccount).toEqual([]);
    expect(result.balanceCheck).toMatchObject({
      opening: 250.5,
      rowsTotal: -220.05,
      expectedClosing: 30.45,
      closing: 30.45,
      matches: true,
    });
    expect(transactions(ctx).count).toBe(beforeCount);
  });

  it('diff-statement reports amount mismatches and wrong-account rows', async () => {
    const { ctx } = await setUpAgent();
    const result = await diffStatement(ctx, {
      account: 'Wallet',
      rows: [
        { date: '2025-11-02', payee: 'Corner Market', amount: '-211.05' },
        { date: '2025-08-16', payee: 'Starting Balance', amount: '1000.00' },
      ],
    });
    expect(result.amountMismatches).toHaveLength(1);
    expect(result.amountMismatches[0]).toMatchObject({
      statementAmount: -211.05,
      existingAmount: -210.05,
      difference: -1,
    });
    expect(result.wrongAccount).toHaveLength(1);
    expect(result.wrongAccount[0]).toMatchObject({ amount: 1000, accountName: 'Savings' });
  });

  it('diff-statement reads CSV with a saved per-bank column map and reuses it', async () => {
    const { ctx } = await setUpAgent();
    const text = 'Posted Date,Description,Debit,Credit\n2025-11-02,Corner Market,210.05,\n2025-11-10,New Shop,10.00,\n';
    const map = JSON.stringify({ date: 'Posted Date', payee: 'Description', debit: 'Debit', credit: 'Credit' });
    const first = await diffStatement(ctx, {
      account: 'Wallet',
      fileName: 'statement.csv',
      text,
      bank: 'Test Bank',
      map,
    });
    expect(first.duplicates).toHaveLength(1);
    expect(first.missing).toHaveLength(1);
    expect(first.statement.map).toMatchObject({ date: 'Posted Date', debit: 'Debit' });
    const sidecar = await readSidecar(ctx);
    expect(sidecar.statementMaps['Test Bank']).toMatchObject({ date: 'Posted Date', payee: 'Description' });

    const second = await diffStatement(ctx, { account: 'Wallet', fileName: 'statement.csv', text, bank: 'Test Bank' });
    expect(second.missing).toHaveLength(1);
    expect(second.duplicates).toHaveLength(1);
  });
});

describe('agent reports and guide', () => {
  it('spending reports by category with monthly trend and overspent flags', async () => {
    const { ctx } = await setUpAgent();
    const result = spending(ctx, { months: 60 });
    const groceries = result.categories.find((c) => c.name === 'Groceries');
    expect(groceries).toBeDefined();
    expect(groceries?.total).toBeGreaterThan(0);
    expect(Object.keys(groceries?.byMonth ?? {}).length).toBe(result.months.length);
    const fuel = result.categories.find((c) => c.name === 'Fuel');
    expect(fuel?.overspent).toBe(true);
    expect(fuel?.overspentMonths).toContain('2025-09');
    expect(result.summary).toContain('Spending by category');
  });

  it('spending prints a table a person can read: a column a month, no more than six across, each figure under its month', async () => {
    const { ctx } = await setUpAgent();
    const result = spending(ctx, { months: 60 });
    expect(result.months.length).toBeGreaterThan(6);
    const f = ctx.budget.view().currency.format;
    const tables = result.summary
      .split('\n\n')
      .map((t) => t.split('\n'))
      .filter((t) => /\d{4}-\d{2}/.test(t[0]) && t.length > 1);
    const seen: string[] = [];
    for (const [head, ...rows] of tables) {
      const months = [...head.matchAll(/\d{4}-\d{2}/g)];
      expect(months.length).toBeLessThanOrEqual(6);
      const fuel = result.categories.find((c) => c.name === 'Fuel');
      const row = rows.find((r) => r.includes('Fuel')) ?? '';
      for (const m of months) {
        seen.push(m[0]);
        const end = m.index + m[0].length;
        expect(row.slice(0, end).endsWith(f(fuel?.byMonth[m[0]] ?? NaN))).toBe(true);
        expect(row[end] === '*').toBe(fuel?.overspentMonths.includes(m[0]));
      }
    }
    expect(seen).toEqual(result.months);
  });

  it('runway reports cash on budget, average and minimum monthly spend and Days of Buffering', async () => {
    const { ctx } = await setUpAgent();
    const result = runway(ctx);
    expect(result.cashOnBudget).toBeCloseTo(724.25, 2);
    expect(result.averageMonthlySpend).toBeGreaterThan(0);
    expect(result.minimumMonthlySpend).toBeGreaterThan(0);
    expect(result.runwayMonthsAtAverage).toBeGreaterThan(0);
    expect(result.summary).toContain('Cash on budget');
    expect(result.summary).toContain('Days of Buffering');
  });

  it('upcoming lists scheduled and yearly-looking bills against their categories', async () => {
    const { ctx } = await setUpAgent();
    const result = upcoming(ctx);
    expect(result.from).toBe(ctx.budget.view().today);
    expect(result.to > result.from).toBe(true);
    expect(Array.isArray(result.items)).toBe(true);
    expect(Array.isArray(result.scheduled)).toBe(true);
    expect(Array.isArray(result.yearlyLooking)).toBe(true);
    expect(result.summary).toContain('Scheduled transactions, ');
  });

  it('guide prints the agent playbook', () => {
    const result = guide();
    expect(result.guide).toContain('Act first');
    expect(result.guide).toContain('diff-statement');
    expect(result.guide).toContain('reconcile');
    expect(result.guide).toContain('--dry-run');
    expect(result.guide).toContain('--json');
    expect(result.guide.toLowerCase()).toContain('hide categories, never delete');
    expect(result.guide).toContain('undo');
  });
});
