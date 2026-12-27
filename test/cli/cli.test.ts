// The duty command line over a temp copy of the Two fixture in a local folder: argument parsing, --json, --dry-run,
// stdin, and a whole agent session through the composition root. No Dropbox token and no real budget are used.
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/main';
import { folderBytes } from '../agent/helpers';

const BUDGET = '/YNAB/Two~D293CE43.ynab4';

function setUpCli() {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-commands-'));
  const root = join(work, 'root');
  const state = join(work, 'state.json');
  cpSync(join(__dirname, '..', 'fixtures', 'Two~D293CE43.ynab4'), join(root, 'YNAB', 'Two~D293CE43.ynab4'), {
    recursive: true,
  });
  return {
    work,
    root,
    state,
    file: (name: string, text: string) => {
      const path = join(work, name);
      writeFileSync(path, text);
      return path;
    },
    run: async (args: string[], opts: { readStdin?: () => Promise<string> } = {}) => {
      const lines: string[] = [];
      await runCli([...args, '--state', state, '--folder', root, '--budget', BUDGET], {
        ...opts,
        out: (text) => lines.push(text),
      });
      return lines.join('\n');
    },
  };
}

type Cli = ReturnType<typeof setUpCli>;

async function json<T = Record<string, unknown>>(
  cli: Cli,
  args: string[],
  opts?: { readStdin?: () => Promise<string> },
): Promise<T> {
  const text = await cli.run([...args, '--json'], opts);
  return JSON.parse(text) as T;
}

describe('the duty command line', () => {
  it('prints the guide and the usage help, which says there is no category delete', async () => {
    const cli = setUpCli();
    const text = await cli.run(['guide']);
    expect(text).toContain('Act first');
    const jsonGuide = await json<{ guide: string }>(cli, ['guide']);
    expect(jsonGuide.guide).toContain('diff-statement');

    const help = await cli.run(['help']);
    expect(help).toContain('There is no category delete');
    expect(help).toContain('hide-category');
    expect(help).toContain('add-transactions');
  });

  it('covers every read command with --json over the local folder', async () => {
    const cli = setUpCli();
    const acc = await json<{ accounts: { name: string; working: number }[] }>(cli, ['accounts']);
    expect(acc.accounts.map((a) => a.name)).toEqual(['Test Account', 'Savings', 'Wallet']);
    const tx = await json<{ count: number; transactions: { id: string; payee: string }[] }>(cli, [
      'transactions',
      '--account',
      'Wallet',
    ]);
    expect(tx.count).toBe(3);
    const budget = await json<{
      month: string;
      availableToBudget: number;
      categories: { name: string; available: number }[];
    }>(cli, ['budget', '2025-11']);
    expect(budget.month).toBe('2025-11');
    expect(budget.categories.find((c) => c.name === 'Groceries')?.available).toBe(452.65);
    const cats = await json<{ categories: { name: string; id: string; hidden: boolean }[] }>(cli, ['categories']);
    expect(cats.categories.find((c) => c.name === 'Groceries')).toMatchObject({ id: 'A16', hidden: false });
    const history = await json<{ count: number; usualCategory: { name: string } }>(cli, [
      'payee-history',
      'Corner Market',
    ]);
    expect(history.count).toBe(3);
    expect(history.usualCategory.name).toBe('Groceries');
    const needs = await json<{ count: number }>(cli, ['needs-category']);
    expect(needs.count).toBe(1);
    const spending = await json<{ categories: { name: string }[] }>(cli, ['spending', '--months', '60']);
    expect(spending.categories.some((c) => c.name === 'Groceries')).toBe(true);
    const runway = await json<{ cashOnBudget: number }>(cli, ['runway']);
    expect(runway.cashOnBudget).toBeCloseTo(724.25, 2);
    const upcoming = await json<{ items: unknown[] }>(cli, ['upcoming']);
    expect(Array.isArray(upcoming.items)).toBe(true);
    const goals = await json<{ goals: unknown[] }>(cli, ['goals']);
    expect(goals.goals).toEqual([]);
  });

  it('dry-run leaves the budget folder byte-identical through the full command line', async () => {
    const cli = setUpCli();
    // Warm up the device twice: the first sync backs up, the second writes this device's full file.
    await cli.run(['accounts']);
    await cli.run(['accounts']);
    const before = folderBytes(cli.root);
    const rows = cli.file(
      'rows.json',
      JSON.stringify([
        { account: 'Wallet', date: '2025-11-20', payee: 'Corner Market', category: 'Groceries', amount: '-9.99' },
      ]),
    );
    const text = await cli.run(['add-transactions', '--dry-run', rows]);
    expect(text).toContain('Dry run');
    expect(folderBytes(cli.root)).toEqual(before);
  });

  it('runs add-transactions twice, budget, reconcile and undo end to end with real output', async () => {
    const cli = setUpCli();
    const rows = cli.file(
      'rows.json',
      JSON.stringify([
        {
          account: 'Wallet',
          date: '2025-11-10',
          payee: 'Corner Market',
          category: 'Groceries',
          amount: '-12.34',
          cleared: false,
        },
        {
          account: 'Wallet',
          date: '2025-11-10',
          payee: 'Corner Market',
          category: 'Groceries',
          amount: '-12.34',
          cleared: false,
        },
      ]),
    );
    const added = await json<{ added: { id: string }[]; skipped: unknown[]; batch: string; backup: { file: string } }>(
      cli,
      ['add-transactions', rows],
    );
    expect(added.added).toHaveLength(2);
    expect(added.skipped).toEqual([]);
    expect(added.backup.file).toMatch(/^Backup_/);

    const again = await json<{ added: unknown[]; skipped: unknown[] }>(cli, ['add-transactions', rows]);
    expect(again.added).toEqual([]);
    expect(again.skipped).toHaveLength(2);

    const month = await json<{ categories: { name: string; available: number }[] }>(cli, ['budget', '2025-11']);
    expect(month.categories.find((c) => c.name === 'Groceries')?.available).toBe(427.97);

    const rec = await json<{ balanced: boolean; reconciled: boolean; batch: string }>(cli, [
      'reconcile',
      'Wallet',
      '--balance',
      '250.50',
      '--date',
      '2025-11-30',
    ]);
    expect(rec).toMatchObject({ balanced: true, reconciled: true });
    const accountsAfterReconcile = await json<{
      accounts: { name: string; lastReconciled: string | null; reconciled: number }[];
    }>(cli, ['accounts']);
    expect(accountsAfterReconcile.accounts.find((a) => a.name === 'Wallet')).toMatchObject({
      lastReconciled: '2025-11-30',
      reconciled: 250.5,
    });

    const undone = await json<{ actions: { applied: boolean }[] }>(cli, ['undo']);
    expect(undone.actions.every((a) => a.applied)).toBe(true);
    const accountsAfterUndo = await json<{
      accounts: { name: string; lastReconciled: string | null; reconciled: number }[];
    }>(cli, ['accounts']);
    expect(accountsAfterUndo.accounts.find((a) => a.name === 'Wallet')).toMatchObject({
      lastReconciled: null,
      reconciled: 0,
    });
  });

  it('reads add-transactions rows from stdin', async () => {
    const cli = setUpCli();
    const rows = JSON.stringify([
      { account: 'Wallet', date: '2025-11-21', payee: 'Corner Market', category: 'Groceries', amount: '-3.21' },
    ]);
    const result = await json<{ added: unknown[] }>(cli, ['add-transactions', '-'], { readStdin: async () => rows });
    expect(result.added).toHaveLength(1);
  });

  it('covers write commands through the command line flags and validates undo', async () => {
    const cli = setUpCli();
    const tx = await json<{ transactions: { id: string; payee: string }[] }>(cli, [
      'transactions',
      '--account',
      'Wallet',
    ]);
    const corner = tx.transactions.find((t) => t.payee === 'Corner Market')?.id ?? '';
    const edited = await json<{ changed: boolean }>(cli, ['edit', corner, '--memo', 'cli edit', '--amount', '-211.05']);
    expect(edited.changed).toBe(true);

    const cafe = (await json<{ transactions: { id: string }[] }>(cli, ['transactions', '--text', 'Cafe']))
      .transactions[0].id;
    const categorized = await json<{ changed: unknown[] }>(cli, ['categorize', cafe, '--category', 'Restaurants']);
    expect(categorized.changed).toHaveLength(1);

    const assigned = await json<{ after: number }>(cli, ['assign', '2025-11', 'Groceries', '100']);
    expect(assigned.after).toBe(100);
    const moved = await json<{ amount: number }>(cli, ['move-money', '2025-11', 'Groceries', 'Fuel', '25']);
    expect(moved.amount).toBe(25);

    const group = await json<{ id: string }>(cli, ['create-group', 'CLI Group']);
    expect(group.id).toBeTruthy();
    const cat = await json<{ id: string }>(cli, ['create-category', 'CLI Group', 'CLI Cat']);
    expect(cat.id).toBeTruthy();
    const hidden = await json<{ changed: boolean; transactions: number }>(cli, ['hide-category', 'Groceries']);
    expect(hidden).toMatchObject({ changed: true, transactions: 3 });
    const renamed = await json<{ changed: boolean }>(cli, ['rename-payee', 'Cafe', 'Cafe Two']);
    expect(renamed.changed).toBe(true);

    const target = await json<{ changed: boolean; description: string }>(cli, [
      'set-target',
      'Groceries',
      '--amount',
      '150',
      '--every',
      'month',
    ]);
    expect(target.changed).toBe(true);
    expect(target.description).toContain('$150.00');
    const goals = await json<{ goals: unknown[] }>(cli, ['goals']);
    expect(goals.goals).toHaveLength(1);

    const undoDry = await json<{ dryRun: boolean; actions: unknown[] }>(cli, ['undo', '--dry-run']);
    expect(undoDry.dryRun).toBe(true);
    expect(undoDry.actions).toHaveLength(1);
    const undone = await json<{ batchSummary: string }>(cli, ['undo']);
    expect(undone.batchSummary).toContain('target');
    const noGoals = await json<{ goals: unknown[] }>(cli, ['goals']);
    expect(noGoals.goals).toEqual([]);
  });

  it('diff-statement through the command line reads JSON and CSV with --map', async () => {
    const cli = setUpCli();
    const statement = cli.file(
      'statement.json',
      JSON.stringify({
        openingBalance: '250.50',
        closingBalance: '30.45',
        rows: [
          { date: '2025-11-02', payee: 'Corner Market', amount: '-210.05' },
          { date: '2025-11-10', payee: 'New Shop', amount: '-10.00' },
        ],
      }),
    );
    const result = await json<{ missing: unknown[]; duplicates: unknown[]; balanceCheck: { matches: boolean } }>(cli, [
      'diff-statement',
      'Wallet',
      statement,
    ]);
    expect(result.missing).toHaveLength(1);
    expect(result.duplicates).toHaveLength(1);
    expect(result.balanceCheck.matches).toBe(true);

    const csv = cli.file(
      'statement.csv',
      'Posted Date,Description,Debit,Credit\n2025-11-02,Corner Market,210.05,\n2025-11-10,New Shop,10.00,\n',
    );
    const mapped = await json<{ missing: unknown[]; duplicates: unknown[] }>(cli, [
      'diff-statement',
      'Wallet',
      csv,
      '--bank',
      'CLI Bank',
      '--map',
      '{"date":"Posted Date","payee":"Description","debit":"Debit","credit":"Credit"}',
    ]);
    expect(mapped.missing).toHaveLength(1);
    expect(mapped.duplicates).toHaveLength(1);
  });

  it('prints the readable summary by default and status keeps its old lines', async () => {
    const cli = setUpCli();
    const accountsText = await cli.run(['accounts']);
    expect(accountsText).toContain('Wallet');
    expect(accountsText).toContain('$250.50');
    const statusText = await cli.run(['status', 'Groceries']);
    expect(statusText).toContain('Groceries\t');
    const reconcile = await cli.run(['reconcile', 'Wallet', '--balance', '40.45', '--date', '2025-11-30']);
    expect(reconcile).toContain('Likely causes');
    expect(reconcile).toContain('Nothing was marked reconciled');
  });
});
