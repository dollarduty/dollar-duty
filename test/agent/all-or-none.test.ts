// A write that fails partway leaves the budget, its history, its files and its undo record as they were, and the same
// command works afterwards; and a dry run refuses what the write itself would. Temp copies of the Two fixture only.
import { describe, expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';
import { type AgentContext, ALL_COMMANDS } from '../../src/engine/agent';
import { pluginCommands, type PluginBudget } from '../../src/engine/agent/plugin';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { createBudgets, type OpenBudget } from '../../src/engine/budget/session';
import { join } from 'node:path';
import { BUDGET, folderBytes, setUpAgent } from './helpers';

const row = (n: number) => ({
  account: 'Wallet',
  date: '2025-11-12',
  payee: `Stall ${n}`,
  category: 'Groceries',
  amount: `-${n}.50`,
});
const ROWS = Array.from({ length: 12 }, (_, i) => row(i + 1));

function run(ctx: AgentContext, name: string, input: Record<string, unknown>) {
  const command = ALL_COMMANDS.find((c) => c.name === name);
  if (!command) throw new Error(`no command ${name}`);
  return Promise.resolve(command.run(ctx, input));
}

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'nothing failed',
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );

/** What a failed write may not change. A backup made before it may stay. */
async function everything(ctx: AgentContext, root: string) {
  const view = ctx.budget.view();
  return {
    records: Object.fromEntries([...ctx.budget.ledger().records()].map(([id, r]) => [id, r.held()])),
    history: view.history,
    waiting: view.waiting,
    status: view.status.kind,
    undo: (await readSidecar(ctx)).undo,
    files: Object.fromEntries(Object.entries(folderBytes(root)).filter(([name]) => !name.includes('.y4backup'))),
  };
}

/** The fixture on a device with only so much room for each thing it keeps, and one earlier batch in its undo record. */
async function setUp() {
  const { root, work } = await setUpAgent();
  const { env } = createNodeEnv({ state: join(work, 'small.json'), folder: root });
  let room = Number.POSITIVE_INFINITY;
  let largest = 0;
  const setItem = (key: string, value: string) => {
    if (value.length > room) throw new Error('The quota has been exceeded.');
    if (key.startsWith('phone:')) largest = value.length;
    env.journal.setItem(key, value);
  };
  const budgets = createBudgets({ ...env, journal: { ...env.journal, setItem } });
  const open = await budgets.open(BUDGET);
  await open.sync();
  const ctx: AgentContext = { budget: open, io: env.folder, watch: budgets.watch };
  await run(ctx, 'add-transactions', {
    rows: [{ account: 'Wallet', date: '2025-11-10', amount: '-30', transferTo: 'Savings' }],
  });
  await open.sync();
  const transfer = open.ledger().transactions.find((t) => t.accountName === 'Wallet' && t.transferAccountId)?.id ?? '';
  return {
    ctx,
    root,
    /** From here on, `more` characters fit beside what is kept now; every later one fits when left out. */
    leave: (more = Number.POSITIVE_INFINITY) => (room = largest + more),
    transfer,
  };
}

/** `ctx`, whose budget passes over the `nth` change made on it. */
function passingOver(ctx: AgentContext, nth: number): AgentContext {
  let n = 0;
  const change: OpenBudget['change'] = (c) => (++n === nth ? { saved: true } : ctx.budget.change(c));
  return { ...ctx, budget: { ...ctx.budget, change } };
}

/** A plugin's command that goes on when `name` fails. */
const goingOn = (name: string, input: Record<string, unknown>) =>
  pluginCommands({
    api: 1,
    name: 'careless',
    commands: [
      {
        name: 'careless',
        about: 'goes on after a failure',
        writes: true,
        run: async (budget: PluginBudget) => {
          await budget.run('create-group', { name: 'Loans' });
          await budget.run(name, input).catch(() => undefined);
          return { summary: 'done' };
        },
      },
    ],
  })[0];

describe('add-transactions that fails partway', () => {
  it('adds none when the device runs out of room, and all of them once there is room', async () => {
    const { ctx, root, leave } = await setUp();
    const before = await everything(ctx, root);
    leave(3000);
    const said = await failure(run(ctx, 'add-transactions', { rows: ROWS }));
    leave();
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe('The transactions were not saved: The quota has been exceeded. The budget is as it was.');

    await run(ctx, 'add-transactions', { rows: ROWS });
    expect(ctx.budget.ledger().transactions.filter((t) => t.payee.startsWith('Stall'))).toHaveLength(12);
    expect((await readSidecar(ctx)).undo).toHaveLength(before.undo.length + 1);
    await run(ctx, 'undo', {});
    expect(ctx.budget.ledger().transactions.filter((t) => t.payee.startsWith('Stall'))).toEqual([]);
  });

  it('adds none when the budget refuses a later row, and says so', async () => {
    const { ctx, root } = await setUp();
    const before = await everything(ctx, root);
    const said = await failure(run(passingOver(ctx, 3), 'add-transactions', { rows: ROWS }));
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe('Row 3 was not added (the budget refused it). The budget is as it was.');
    await run(ctx, 'add-transactions', { rows: ROWS });
    expect((await readSidecar(ctx)).undo).toHaveLength(before.undo.length + 1);
  });

  it('takes its whole plan with it, and a plugin that goes on after the failure', async () => {
    const { ctx, root } = await setUp();
    const before = await everything(ctx, root);
    const steps = [
      { do: 'create-group', name: 'Loans' },
      { do: 'add-transactions', rows: ROWS },
    ];
    const plan = await failure(run(passingOver(ctx, 4), 'apply', { steps }));
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(plan).toBe('Step 2 (add-transactions): Row 3 was not added (the budget refused it). Nothing was written.');

    const plugin = goingOn('add-transactions', { rows: ROWS });
    const said = await failure(Promise.resolve(plugin.run(passingOver(ctx, 4), {})));
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe('Row 3 was not added (the budget refused it).');
  });

  it('says the rows may still go up when a device keeps what it said it could not', async () => {
    const { ctx } = await setUp();
    const { draft } = ctx.budget;
    const keeping: OpenBudget['draft'] = async (work, keep) => {
      await draft(work, keep);
      throw new Error('the disk is full');
    };
    const said = await failure(
      run({ ...ctx, budget: { ...ctx.budget, draft: keeping } }, 'add-transactions', { rows: ROWS }),
    );
    expect(ctx.budget.view().waiting).toBeGreaterThan(0);
    expect(said).toMatch(/^The transactions were not saved: the disk is full\. /);
    expect(said).toMatch(/may still go up/);
    expect(said).not.toMatch(/as it was/);
  });
});

describe('an edit the budget does not keep', () => {
  // The two accounts of a transfer changed places: the budget writes it from the side it was entered on, the other way round.
  const swapped = (id: string) => ({ id, account: 'Savings', transferTo: 'Wallet' });

  it('leaves the budget as it was, and says so', async () => {
    const { ctx, root, transfer } = await setUp();
    const before = await everything(ctx, root);
    const said = await failure(run(ctx, 'edit', swapped(transfer)));
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe(`The budget did not keep the edited amount on ${transfer}. The budget is as it was.`);
    await run(ctx, 'edit', { id: transfer, amount: '-31' });
    expect(ctx.budget.ledger().transaction(transfer)?.amount).toBe(-31);
  });

  it('is not kept by a plugin that goes on after the failure', async () => {
    const { ctx, root, transfer } = await setUp();
    const before = await everything(ctx, root);
    const said = await failure(Promise.resolve(goingOn('edit', swapped(transfer)).run(ctx, {})));
    await ctx.budget.sync();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe(`The budget did not keep the edited amount on ${transfer}.`);
  });

  it('changes nothing when the device has no room, and works once it has', async () => {
    const { ctx, root, leave, transfer } = await setUp();
    const before = await everything(ctx, root);
    const edit = { id: transfer, memo: 'changed' };
    leave(10);
    const said = await failure(run(ctx, 'edit', edit));
    leave();
    expect(await everything(ctx, root)).toEqual(before);
    expect(said).toBe(`Transaction ${transfer} was not saved: The quota has been exceeded. The budget is as it was.`);
    await run(ctx, 'edit', edit);
    expect(ctx.budget.ledger().transaction(transfer)?.memo).toBe('changed');
    await run(ctx, 'undo', {});
    expect(ctx.budget.ledger().transaction(transfer)?.memo).toBe('');
  });
});

describe('a dry run of an edit to a reconciled transaction', () => {
  async function reconciled() {
    const { ctx, root } = await setUpAgent();
    await run(ctx, 'reconcile', { account: 'Wallet', balance: '250.50', date: '2025-08-30' });
    const row = ctx.budget.ledger().transactions.find((t) => t.reconciled);
    if (!row) throw new Error('nothing was reconciled');
    return { ctx, root, row };
  }

  it.each([{ amount: '1' }, { date: '2025-08-17' }, { account: 'Savings' }, { cleared: false }])(
    'refuses %o as the edit does',
    async (fields) => {
      const { ctx, root, row } = await reconciled();
      const files = folderBytes(root);
      const real = await failure(run(ctx, 'edit', { id: row.id, ...fields }));
      expect(real).toMatch(/is reconciled/);
      expect(await failure(run(ctx, 'edit', { id: row.id, ...fields, dryRun: true }))).toBe(real);
      expect(folderBytes(root)).toEqual(files);
    },
  );

  it('still tells what may change, and that nothing would', async () => {
    const { ctx, row } = await reconciled();
    const memo = await run(ctx, 'edit', { id: row.id, memo: 'opening', dryRun: true });
    expect(memo.summary).toMatch(/^Dry run: would change/);
    const same = await run(ctx, 'edit', { id: row.id, amount: String(row.amount), date: row.date, dryRun: true });
    expect(same.summary).toBe(`Nothing changed on transaction ${row.id}.`);
  });
});
