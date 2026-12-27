// A payee renamed in either view: a new name, or another payee's name (in any case), which combines the two as
// desktop's renamePayee does and can't be undone; and which payees Rename Existing would take in.
import { type Change, payeeNameProblem, ruleMatches } from '../budget/changes';
import type { Payee } from '../budget/model';

/** A name typed for `payee`: the change, the payee it would combine into, or why it can't be used; null when unchanged. */
export function renameOf(
  payee: Payee,
  typed: string,
  all: readonly Payee[],
): { change: Change; into: Payee | null } | { problem: string } | null {
  const name = typed.trim();
  if (name === payee.name) return null;
  const problem = payeeNameProblem(typed);
  if (problem) return { problem };
  const into = all.find((p) => p.id !== payee.id && p.name.toLowerCase() === name.toLowerCase()) ?? null;
  return { change: { renamePayee: payee.id, name }, into };
}

/** The payees whose transactions Rename Existing would rename to `payee`: used ones its rules match. */
export function renamedBy(payee: Payee, all: readonly Payee[]): Payee[] {
  return all.filter((q) => q.id !== payee.id && q.used && payee.rules.some((r) => ruleMatches(r, q.name)));
}
