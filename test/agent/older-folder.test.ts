// One state file used with a folder and then with an older copy of it (Dropbox's app not caught up yet): the command is
// refused with nothing written, and works once the folder has caught up. Temp copies of the Two fixture only.
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';
import { type AgentContext, ALL_COMMANDS } from '../../src/engine/agent';
import { createBudgets } from '../../src/engine/budget/session';
import { BUDGET, folderBytes, setUpAgent } from './helpers';

/** A new run of the command line: the budget in `folder`, opened with what `state` keeps. */
async function run(state: string, folder: string): Promise<AgentContext> {
  const { env } = createNodeEnv({ state, folder });
  const budgets = createBudgets(env);
  return { budget: await budgets.open(BUDGET), io: env.folder, watch: budgets.watch };
}

const AMOUNTS: Record<string, string> = { One: '-1.11', Two: '-2.22', Three: '-3.33' };
const row = (memo: string) => ({
  account: 'Wallet',
  date: '2025-11-12',
  payee: 'Corner Market',
  category: 'Groceries',
  amount: AMOUNTS[memo],
  memo,
});
const enter = async (ctx: AgentContext, memo: string) =>
  ALL_COMMANDS.find((c) => c.name === 'add-transactions')!.run(ctx, { rows: [row(memo)] });
const memosIn = (ctx: AgentContext) =>
  ctx.budget
    .ledger()
    .transactions.map((t) => t.memo)
    .filter((m) => m in AMOUNTS)
    .sort();

it('a transaction entered in an older copy of the folder is refused, and never lost', async () => {
  const { work, root, state, ctx } = await setUpAgent();
  const stale = join(work, 'stale');
  await enter(ctx, 'One');
  cpSync(root, stale, { recursive: true });
  await enter(await run(state, root), 'Two');

  const before = folderBytes(stale);
  const refused = await run(state, stale);
  await expect(enter(refused, 'Three')).rejects.toThrow(/older than what this device already sent/);
  expect(folderBytes(stale)).toEqual(before);
  // Refused before the transaction was made, so making it again makes it once.
  expect(refused.budget.view().waiting).toBe(0);

  rmSync(stale, { recursive: true });
  cpSync(root, stale, { recursive: true });
  await enter(await run(state, stale), 'Three');
  expect(memosIn(await run(join(work, 'fresh.json'), stale))).toEqual(['One', 'Three', 'Two']);
});

it('one that goes older between the read and the write keeps the transaction, says so, and sends it with the next run', async () => {
  const { work, root, state, ctx } = await setUpAgent();
  const copy = join(work, 'copy');
  await enter(ctx, 'One');
  cpSync(root, copy, { recursive: true });
  const second = await run(state, root);
  await enter(second, 'Two');
  const current = join(work, 'current');
  cpSync(root, current, { recursive: true });

  rmSync(root, { recursive: true });
  cpSync(copy, root, { recursive: true });
  await expect(enter(second, 'Three')).rejects.toThrow(/saved on this device.*Don’t make it again/);

  rmSync(root, { recursive: true });
  cpSync(current, root, { recursive: true });
  expect((await run(state, root)).budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
  expect(memosIn(await run(join(work, 'fresh.json'), root))).toEqual(['One', 'Three', 'Two']);
});
