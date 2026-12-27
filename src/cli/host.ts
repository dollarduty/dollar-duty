// The budget a command works on: this computer's storage (Dropbox, or with --folder a folder on this disk), which of its
// budgets, and that budget opened as the engine/agent commands take it.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createNodeEnv } from '../adapters/node';
import type { AgentContext } from '../engine/agent';
import { type Budgets, createBudgets } from '../engine/budget/session';
import { problemWords } from '../engine/words/problem';
import { RUN } from './setup';

export const DEFAULT_STATE = join(homedir(), '.dollar-duty', 'cli-state.json');

export type NodeFetch = NonNullable<Parameters<typeof createNodeEnv>[0]['fetch']>;

/** Where this computer keeps its sign-in and settings, and where its budgets are. */
export interface Place {
  /** The state file; DEFAULT_STATE by default. */
  state?: string;
  /** The budget folder on this computer, instead of the budget in Dropbox. */
  folder?: string;
  /** Dropbox's network, for tests. */
  fetch?: NodeFetch;
}

export type Host = ReturnType<typeof hostFor>;

/** The budgets of this computer's storage: Dropbox, or with --folder a folder on this disk. */
export function hostFor(options: Place) {
  const { env, dropbox } = createNodeEnv({
    state: resolve(options.state ?? DEFAULT_STATE),
    fetch: options.fetch,
    folder: options.folder === undefined ? undefined : resolve(options.folder),
  });
  // A folder on this computer needs no account, and must not touch the Dropbox token to find out that it doesn't.
  if (options.folder === undefined && !dropbox.signedIn())
    throw new Error(`Not signed in to Dropbox. Run: ${RUN} sign-in`);
  return { env, budgets: createBudgets(env) };
}

/** The settings beside the state file: which budget commands use when none is named. */
function settingsFile(state: string): string {
  return join(dirname(resolve(state)), 'settings.json');
}
export function savedBudget(state: string): string | null {
  try {
    const budget = JSON.parse(readFileSync(settingsFile(state), 'utf8')).budget;
    return typeof budget === 'string' && budget ? budget : null;
  } catch {
    return null;
  }
}
export function saveBudget(state: string, budget: string): void {
  writeFileSync(settingsFile(state), JSON.stringify({ budget }, null, 2), { mode: 0o600 });
}

/**
 * Where a dry run keeps the plan it read from YNAB, so the import after it makes exactly what was shown and needs the
 * token no more. Only this person can read it, and the import deletes it.
 */
export function savedPlanFile(state: string): string {
  return join(dirname(resolve(state)), 'ynab-plan.json');
}
export function savePlan(state: string, plan: unknown): string {
  const file = savedPlanFile(state);
  mkdirSync(dirname(file), { recursive: true });
  // A file already there would keep its own permissions.
  rmSync(file, { force: true });
  writeFileSync(file, JSON.stringify(plan), { mode: 0o600 });
  return file;
}

/** A budget path as the storage names it (/YNAB/Name~1234.ynab4), rather than a budget's name. */
export const isBudgetPath = (text: string) => text.startsWith('/') && /\.ynab4\/?$/i.test(text);

export async function listBudgets(budgets: Budgets) {
  const found = await budgets.find();
  if (found.problem && !found.choices.length)
    throw new Error(problemWords(found.problem) || 'The budgets could not be listed.');
  return found.choices.filter((c) => c.kind === 'budget');
}

/** The budget a name or path means: a path as it is, a name by the budgets there are (case ignored). */
export async function budgetNamed(budgets: Budgets, text: string): Promise<string> {
  if (isBudgetPath(text)) return text;
  const all = await listBudgets(budgets);
  const match = all.filter((b) => b.name.toLowerCase() === text.trim().toLowerCase());
  if (match.length === 1) return match[0].path;
  if (match.length > 1)
    throw new Error(
      `More than one budget is called “${text}”: give its path (${match.map((b) => b.path).join(', ')}).`,
    );
  throw new Error(
    `No budget called “${text}”. ${all.length ? `There are: ${all.map((b) => b.name).join(', ')}.` : `There are none yet: ${RUN} create-budget "<name>"`}`,
  );
}

/** Which budget a command is for: the one named, the one picked with `use`, else the only one. */
export async function whichBudget(budgets: Budgets, named: string | undefined, state: string): Promise<string> {
  if (named !== undefined) return budgetNamed(budgets, named);
  const saved = savedBudget(state);
  if (saved) return saved;
  const all = await listBudgets(budgets);
  if (all.length === 1) return all[0].path;
  if (!all.length)
    throw new Error(`There is no budget yet. Make one: ${RUN} create-budget "<name>" --currency <ISO code>`);
  throw new Error(
    `There are ${all.length} budgets: ${all.map((b) => b.name).join(', ')}. Pick one: ${RUN} use "<name>"`,
  );
}

/** Opens the budget at `path`, read and synced. */
export async function openBudget(path: string, { env, budgets }: Host, folder?: string): Promise<AgentContext> {
  const open = await budgets.open(path);
  const view = open.view();
  // Nothing is read until the budget has been read once: a sync that could not read it says why.
  if (!view.loaded) {
    // One that was moved, renamed or deleted (or is in another --folder) fails like a dropped connection: look before saying so.
    const found = await budgets.find().catch(() => null);
    if (
      found &&
      (!found.problem || found.problem.kind === 'no-budget') &&
      !found.choices.some((c) => c.path.toLowerCase() === path.toLowerCase())
    ) {
      const there = found.choices.filter((c) => c.kind === 'budget').map((c) => c.name);
      throw new Error(
        `The budget ${path} isn’t in ${folder === undefined ? 'this Dropbox' : folder}. ${there.length ? `There are: ${there.join(', ')}. Pick one: ${RUN} use "<name>"` : `There are none there: ${RUN} create-budget "<name>"`}`,
      );
    }
    throw new Error(problemWords(view.status.problem) || `${path} could not be read`);
  }
  return { budget: open, io: env.folder, watch: budgets.watch, now: () => new Date().toISOString() };
}
