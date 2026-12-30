// Which rules a new budget is made on (Budgets.newBudgetRules), read from the budgets the person already has.
import type { Rules } from '../../core/math';
import { type BrowseIO, findBudgets, readRules } from '../../sync';

/** YNAB 4's, or new YNAB's when a budget in the YNAB folder, or the one at `at` (which may be outside it), is on those. */
export async function rulesForNew(io: BrowseIO, at: string): Promise<Rules> {
  const listed = (await findBudgets(io)).filter((c) => c.kind === 'budget').map((c) => c.path);
  const all = await Promise.all([...new Set(at ? [at, ...listed] : listed)].map((p) => readRules(io, p)));
  if (all.some((r) => 'rules' in r && r.rules === 'nynab')) return 'nynab';
  if (all.some((r) => 'unknown' in r))
    throw new Error('One of your budgets was made by a later version of Dollar Duty. Reload the app to update it.');
  return 'ynab4';
}
