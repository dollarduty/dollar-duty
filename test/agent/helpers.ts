// Test helpers for the agent commands: one fresh copy of the Two fixture in a temporary local folder, with its own
// state file, opened through the same node host the command line uses. No real budget is ever touched.
import { cpSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeEnv } from '../../src/adapters/node';
import type { AgentContext } from '../../src/engine/agent';
import { createBudgets, type OpenBudget } from '../../src/engine/budget/session';

export const BUDGET = '/YNAB/Two~D293CE43.ynab4';

export interface AgentSetup {
  work: string;
  root: string;
  state: string;
  budget: string;
  open: OpenBudget;
  ctx: AgentContext;
}

export async function setUpAgent(): Promise<AgentSetup> {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-agent-'));
  const root = join(work, 'root');
  const state = join(work, 'state.json');
  cpSync(join(__dirname, '..', 'fixtures', 'Two~D293CE43.ynab4'), join(root, 'YNAB', 'Two~D293CE43.ynab4'), {
    recursive: true,
  });
  const { env } = createNodeEnv({ state, folder: root });
  const budgets = createBudgets(env);
  const open = await budgets.open(BUDGET);
  if (!open.view().loaded) throw new Error('fixture budget did not load');
  const ctx: AgentContext = { budget: open, io: env.folder, watch: budgets.watch, now: () => new Date().toISOString() };
  return { work, root, state, budget: BUDGET, open, ctx };
}

/** Every file under `root`, with its bytes as base64, for a byte-identical check. */
export function folderBytes(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const key = rel ? `${rel}/${name}` : name;
      if (statSync(path).isDirectory()) walk(path, key);
      else out[key] = readFileSync(path).toString('base64');
    }
  };
  walk(root, '');
  return out;
}
