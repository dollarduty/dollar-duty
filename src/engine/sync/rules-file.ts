// Which rules a budget's numbers follow, kept in dollar-duty.json beside Budget.ymeta so every device of the budget
// agrees. YNAB 4 desktop reads only the folders inside a budget's folder, as it
// leaves readme.txt there alone, so it never sees this file, and a restore on desktop (a new data folder) keeps it.
//
// No file is YNAB 4's rules: a budget is desktop's unless it was made on new YNAB's. The choice is made
// with the budget (create-budget.ts) and never changed; an earlier version of the app could switch it.

import { join, type SyncIO } from './io';

export const RULES_FILE = 'dollar-duty.json';

/** YNAB 4 desktop's rules, or new YNAB's. The same values as the engine's Rules. */
export type BudgetRules = 'ynab4' | 'nynab';

const KNOWN: readonly string[] = ['ynab4', 'nynab'] satisfies BudgetRules[];

/** What the file says. `unknown`: a rules value this version doesn't know (a later version wrote it). */
export type ReadRules = { rules: BudgetRules } | { unknown: string };

/** The budget's rules: 'ynab4' when it has no file. A file that isn't ours to read is an error, never a silent default. */
export async function readRules(io: SyncIO, budgetPath: string): Promise<ReadRules> {
  const names = await io.list(budgetPath);
  if (!names.includes(RULES_FILE)) return { rules: 'ynab4' };
  const text = await io.read(join(budgetPath, RULES_FILE));
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${RULES_FILE} in this budget isn’t JSON.`);
  }
  const rules = data && typeof data === 'object' ? (data as Record<string, unknown>).rules : undefined;
  if (rules === undefined) return { rules: 'ynab4' };
  return typeof rules === 'string' && KNOWN.includes(rules)
    ? { rules: rules as BudgetRules }
    : { unknown: String(rules) };
}

/** Says which rules a budget being made is on. Made once, never written over. */
export const createRules = (io: SyncIO, budgetPath: string, rules: BudgetRules): Promise<void> =>
  io.create(join(budgetPath, RULES_FILE), `${JSON.stringify({ rules }, null, '\t')}\n`);
