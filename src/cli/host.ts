// The budget a command works on: this computer's storage (Dropbox, or with --folder a folder on this disk), which of its
// budgets, and that budget opened as the engine/agent commands take it.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createNodeEnv } from '../adapters/node';
import type { AgentContext } from '../engine/agent';
import { type Budgets, createBudgets } from '../engine/budget/session';
import { problemWords } from '../engine/words/problem';
import { isFolder } from './folder';
import { RUN } from './setup';

export const DEFAULT_STATE = join(homedir(), '.dollar-duty', 'cli-state.json');

/** Where Muse keeps its Dropbox connector. */
export const MUSE_CONNECTOR = '/opt/hatch/bin/dropbox';

export type NodeFetch = NonNullable<Parameters<typeof createNodeEnv>[0]['fetch']>;

/** Where this computer keeps its sign-in and settings, and where its budgets are. */
export interface Place {
  /** The state file; DEFAULT_STATE by default. */
  state?: string;
  /** The budget folder on this computer, instead of the budget in Dropbox. */
  folder?: string;
  /** An assistant's Dropbox connector (a program), instead of signing in; the remembered one by default. */
  connector?: string;
  /** Dropbox's network, for tests. */
  fetch?: NodeFetch;
}

export type Host = ReturnType<typeof hostFor>;

/** The budgets of this computer's storage: Dropbox, or with --folder a folder on this disk. */
export function hostFor(options: Place) {
  // Looked for first: a folder that is gone (an unmounted drive) would read as empty, and a write would make it anew.
  if (options.folder !== undefined && !isFolder(options.folder))
    throw new Error(
      `The budget folder ${resolve(options.folder)} isn’t there: is its drive connected? Nothing was read or written. For another folder: ${RUN} setup --folder <dir>. For Dropbox: ${RUN} sign-in`,
    );
  const state = options.state ?? DEFAULT_STATE;
  const program = options.folder === undefined ? (options.connector ?? savedConnector(state)) : undefined;
  const { env, dropbox } = createNodeEnv({
    state: resolve(state),
    fetch: options.fetch,
    folder: options.folder === undefined ? undefined : resolve(options.folder),
    connector: program === undefined ? undefined : { program, copies: copiesFolder(state) },
  });
  // A folder or a connector needs no account, and must not touch the Dropbox token to find out that it doesn't.
  if (options.folder === undefined && program === undefined && !dropbox.signedIn())
    throw new Error(
      `Not signed in to Dropbox. Run: ${RUN} ${existsSync(MUSE_CONNECTOR) ? 'setup --connector' : 'sign-in'}`,
    );
  return { env, budgets: createBudgets(env) };
}

/** The settings beside the state file: the budget commands use when none is named, and the folder or connector setup remembered. */
interface Settings {
  budget?: string;
  folder?: string;
  connector?: string;
}

function settingsFile(state: string): string {
  return join(dirname(resolve(state)), 'settings.json');
}

/** A file that is there and can't be read is an error: read as empty, a remembered folder would give way to Dropbox. */
function settings(state: string): Settings {
  const file = settingsFile(state);
  try {
    const { budget, folder, connector } = JSON.parse(readFileSync(file, 'utf8'));
    return {
      ...(typeof budget === 'string' && budget && { budget }),
      ...(typeof folder === 'string' && folder && { folder }),
      ...(typeof connector === 'string' && connector && { connector }),
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`${file} can’t be read: ${e instanceof Error ? e.message : String(e)}. Fix or delete it.`);
  }
}

/** Changes what is given and keeps the rest; `undefined` forgets. Replaced as a whole, so never left half written. */
function saveSettings(state: string, change: Settings): void {
  const file = settingsFile(state);
  const next = { ...settings(state), ...change };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

export const savedBudget = (state: string): string | null => settings(state).budget ?? null;
export const saveBudget = (state: string, budget: string | undefined) => saveSettings(state, { budget });
export const savedFolder = (state: string): string | undefined => settings(state).folder;
export const savedConnector = (state: string): string | undefined => settings(state).connector;

/** Where a connector's downloads are kept between runs. */
const copiesFolder = (state: string) => join(dirname(resolve(state)), 'connector-files');

/** Remembers where the budgets are: a folder, a connector, or with neither, Dropbox. Copies made through a connector go with it. */
export function saveStorage(state: string, to: { folder?: string; connector?: string }): void {
  saveSettings(state, { folder: to.folder, connector: to.connector });
  if (to.connector === undefined) rmSync(copiesFolder(state), { recursive: true, force: true });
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

/** What is said after a write to a folder: whether it has been uploaded can't be known from here. */
export const savedToWords = (folder: string) =>
  `Saved to the folder ${folder}. An app that syncs it uploads it from there: this can’t tell when that is done.`;

export async function listBudgets(budgets: Budgets) {
  const found = await budgets.find();
  if (found.problem && !found.choices.length)
    throw new Error(problemWords(found.problem) || 'The budgets could not be listed.');
  return found.choices.filter((c) => c.kind === 'budget');
}

/** Whether the budget at `path` is one of this storage's. */
export const hasBudget = async (budgets: Budgets, path: string) =>
  (await listBudgets(budgets)).some((b) => b.path.toLowerCase() === path.toLowerCase());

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

/**
 * Which budget a command is for: the one named, the one picked with `use`, else the only one. In a folder given for this
 * command alone, while another is remembered, the one picked counts only if it is there too.
 */
export async function whichBudget(
  budgets: Budgets,
  named: string | undefined,
  state: string,
  folder?: string,
): Promise<string> {
  if (named !== undefined) return budgetNamed(budgets, named);
  const saved = savedBudget(state);
  const kept = savedFolder(state);
  const elsewhere = kept !== undefined && folder !== kept;
  if (saved && (!elsewhere || (await hasBudget(budgets, saved)))) return saved;
  const all = await listBudgets(budgets);
  if (all.length === 1) return all[0].path;
  if (!all.length)
    throw new Error(`There is no budget yet. Make one: ${RUN} create-budget "<name>" --currency <ISO code>`);
  throw new Error(
    `There are ${all.length} budgets: ${all.map((b) => b.name).join(', ')}. Pick one: ${elsewhere ? 'add --budget "<name>"' : `${RUN} use "<name>"`}`,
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
