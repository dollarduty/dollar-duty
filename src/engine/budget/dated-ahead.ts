// An edit that dates a transaction ahead leaves it in the register, as YNAB 4 does, where it counts in the balances at
// once. The phone's toast and desktop's say so and offer Move to scheduled transactions (record.ts toSchedule).
import type { Entity } from '../sync';
import type { Fact } from './values';
import type { Change } from './record';
import type { BudgetView } from './types';

/**
 * The transaction an edit just moved from today or before to a day ahead, by its id; undefined for any other change, and
 * for an import, which the bank has seen: moving it would delete it. `source` is read here because the edit approves it,
 * after which the view no longer tells an import from the rest.
 */
export function movedAhead(change: Change, facts: readonly Fact[], today: string, budget: ReadonlyMap<string, Entity>): string | undefined {
  if (!('edit' in change) || String(budget.get(change.edit)?.source ?? '').startsWith('Imported')) return undefined;
  const date = facts.find((f) => f.field === 'date' && f.key === change.edit);
  return date && String(date.before) <= today && String(date.after) > today ? change.edit : undefined;
}

/**
 * The change that has it wait for its date, while that still makes sense (asked again as the offer is taken): null once
 * it is gone or dated back, for one the bank has seen (cleared, reconciled or matched), whose date ahead is
 * likelier a slip, and for the other side of a split's line, which moves with its split. `losesCheck`: a schedule has no
 * check number.
 */
export function scheduleOffer(view: Pick<BudgetView, 'accounts' | 'hiddenAccounts' | 'today'>, id: string): { change: Change; losesCheck: boolean } | null {
  for (const a of [...view.accounts, ...view.hiddenAccounts]) {
    const t = a.transactions.find((x) => x.id === id);
    if (!t) continue;
    if (t.date <= view.today || t.cleared || t.reconciled || t.splitLine || t.review === 'matched') return null;
    return { change: { toSchedule: id, move: true, today: view.today }, losesCheck: Boolean(t.checkNumber) };
  }
  return null;
}
