// What a write says and leaves when something fails around it: refused before anything changes when its undo record can't
// be read, and told as kept, not to be made again, when only the sending failed. Temp copies of the Two fixture only.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';
import { type AgentContext, ALL_COMMANDS } from '../../src/engine/agent';
import { deviceKey, readSidecar, sidecarFileName } from '../../src/engine/agent/sidecar';
import { createBudgets } from '../../src/engine/budget/session';
import { BUDGET, folderBytes, setUpAgent } from './helpers';

const MONTH = '2025-11';
const TRANSACTION = 'B13F0982-D522-7D85-3B9E-4EC57057F0D7';
type Write = [command: string, input: Record<string, unknown>, first?: [string, Record<string, unknown>]];
const ROWS = [
  { account: 'Wallet', date: '2025-11-12', payee: 'Corner Market', category: 'Groceries', amount: '-9.99' },
];

/** Every command that makes one write of its own, with an input that changes the fixture. */
const WRITES: Write[] = [
  ['add-account', { name: 'Spare', type: 'checking', balance: '10' }],
  ['rename-account', { account: 'Wallet', name: 'Purse' }],
  ['close-account', { account: 'Wallet' }],
  ['reopen-account', { account: 'Wallet' }, ['close-account', { account: 'Wallet' }]],
  ['set-opening-balance', { account: 'Wallet', balance: '999' }],
  ['create-group', { name: 'Loans' }],
  ['rename-group', { group: 'Loans', name: 'Debts' }, ['create-group', { name: 'Loans' }]],
  ['create-category', { group: 'Loans', name: 'Car' }, ['create-group', { name: 'Loans' }]],
  ['rename-category', { category: 'Fuel', name: 'Petrol' }],
  ['hide-category', { category: 'Fuel' }],
  ['unhide-category', { category: 'Fuel' }, ['hide-category', { category: 'Fuel' }]],
  ['rename-payee', { old: 'Corner Market', new: 'Corner Shop' }],
  ['add-transactions', { rows: ROWS }],
  ['edit', { id: TRANSACTION, memo: 'changed' }],
  ['categorize', { ids: [TRANSACTION], category: 'Fuel' }],
  ['assign', { month: MONTH, category: 'Groceries', amount: '123' }],
  ['move-money', { month: MONTH, from: 'Groceries', to: 'Fuel', amount: '5' }],
  ['set-target', { category: 'Groceries', amount: '125', every: 'month' }],
  ['reconcile', { account: 'Wallet', balance: '250.50', date: '2025-11-30' }],
];
/** These make several writes as one, or take one back. */
const TOGETHER = ['cover-spending', 'undo', 'apply'];
const PLAN = {
  steps: [
    { do: 'create-group', name: 'Loans' },
    { do: 'assign', month: MONTH, category: 'Groceries', amount: '123' },
  ],
};

function run(ctx: AgentContext, name: string, input: Record<string, unknown>) {
  const command = ALL_COMMANDS.find((c) => c.name === name);
  if (!command) throw new Error(`no command ${name}`);
  return Promise.resolve(command.run(ctx, input));
}

const state = (ctx: AgentContext) => ({
  records: Object.fromEntries([...ctx.budget.ledger().records()].map(([id, r]) => [id, r.held()])),
  targets: ctx.budget.view().targets,
  waiting: ctx.budget.view().waiting,
});

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'nothing failed',
    (e: unknown) => (e instanceof Error ? e.message : String(e)),
  );

/** The fixture, whose connection drops once `ctx`'s next write has made its backup. */
async function droppingAfterBackup() {
  const { root, work } = await setUpAgent();
  const { env } = createNodeEnv({ state: join(work, 'dropping.json'), folder: root });
  let online = true;
  const budgets = createBudgets({ ...env, network: { ...env.network, online: () => online } });
  const open = await budgets.open(BUDGET);
  await open.sync();
  const ctx: AgentContext = { budget: open, io: env.folder, watch: budgets.watch };
  const dropping: AgentContext = {
    ...ctx,
    budget: {
      ...open,
      backupNow: async () => {
        const made = await open.backupNow();
        online = false;
        return made;
      },
    },
  };
  return { ctx, dropping, reconnect: () => (online = true) };
}

describe('a write whose undo record can’t be read', () => {
  it('covers every command that writes', () => {
    const writing = ALL_COMMANDS.filter((c) => c.writes).map((c) => c.name);
    expect([...WRITES.map(([name]) => name), ...TOGETHER].sort()).toEqual(writing.sort());
  });

  it.each(WRITES)('%s changes nothing, and works once the record reads again', async (name, input, first) => {
    const { ctx, root } = await setUpAgent();
    if (first) await run(ctx, ...first);
    await ctx.budget.sync();
    const file = join(root, BUDGET, sidecarFileName(deviceKey(ctx)));
    writeFileSync(file, '{"version":');
    const before = state(ctx);
    const files = folderBytes(root);

    expect(await failure(run(ctx, name, input))).toContain('isn’t JSON');
    await ctx.budget.sync();
    expect(state(ctx)).toEqual(before);
    expect(folderBytes(root)).toEqual(files);

    writeFileSync(file, '{"version":1,"imports":{},"undo":[],"statementMaps":{}}');
    await run(ctx, name, input);
    expect(state(ctx)).not.toEqual(before);
    expect((await readSidecar(ctx)).undo).toHaveLength(1);
  });
});

describe('a write made but not sent', () => {
  it.each(WRITES.filter(([name, , first]) => !first && name !== 'set-target'))(
    '%s says it is kept and not to be made again, and goes up later',
    async (name, input) => {
      const { ctx, dropping, reconnect } = await droppingAfterBackup();
      const said = await failure(run(dropping, name, input));
      expect(said).toMatch(/saved on this device/);
      expect(said).toMatch(/next sync/);
      expect(said).toMatch(/Don’t make it again/);
      expect(said).toMatch(/no undo batch/);
      expect(ctx.budget.view().waiting).toBeGreaterThan(0);
      reconnect();
      await ctx.budget.sync();
      expect(ctx.budget.view().waiting).toBe(0);
      expect(ctx.budget.view().status.kind).toBe('ok');
    },
  );

  it('a plan says all of it is kept, and which targets were not set', async () => {
    const { ctx, dropping, reconnect } = await droppingAfterBackup();
    const target = { do: 'set-target', category: 'Groceries', amount: '125', every: 'month' };
    const said = await failure(run(dropping, 'apply', { steps: [...PLAN.steps, target] }));
    expect(said).toMatch(/2 changes made together are saved on this device/);
    expect(said).toMatch(/Don’t make them again/);
    expect(said).toMatch(/1 target was not set/);
    reconnect();
    await ctx.budget.sync();
    expect(ctx.budget.ledger().groups.some((g) => g.name === 'Loans')).toBe(true);
    expect(ctx.budget.view().targets).toEqual({});
  });

  it('a plan of targets alone says none was set', async () => {
    const { dropping } = await droppingAfterBackup();
    const target = { do: 'set-target', category: 'Groceries', amount: '125', every: 'month' };
    const said = await failure(run(dropping, 'apply', { steps: [target] }));
    expect(said).toMatch(/1 target was not set/);
    expect(said).not.toMatch(/again/);
  });

  it('an undo says it is kept, and leaves its batch to be looked at', async () => {
    const { ctx, dropping, reconnect } = await droppingAfterBackup();
    await run(ctx, 'assign', { month: MONTH, category: 'Groceries', amount: '123' });
    const said = await failure(run(dropping, 'undo', {}));
    expect(said).toMatch(/The undo is saved on this device/);
    expect(said).toMatch(/Don’t make it again/);
    reconnect();
    await ctx.budget.sync();
    expect(ctx.budget.view().waiting).toBe(0);
  });
});

describe('a write sent whose undo record can’t be saved', () => {
  it.each([
    ['add-transactions', { rows: ROWS }],
    ['apply', PLAN],
  ])('%s says it is in the budget and not to be made again', async (name, input) => {
    const { ctx } = await setUpAgent();
    const refuse = () => Promise.reject(new Error('the disk is full'));
    const said = await failure(run({ ...ctx, io: { ...ctx.io, write: refuse, create: refuse } }, name, input));
    expect(said).toMatch(/the disk is full/);
    expect(said).toMatch(/in the budget/);
    expect(said).toMatch(/Don’t make (it|them) again/);
    expect(ctx.budget.view().waiting).toBe(0);
  });
});
