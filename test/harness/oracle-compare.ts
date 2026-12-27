// What desktop's own code computed (the oracle's report) against what Dollar Duty's screens show for the same folder:
// Available to Budget per month, each category's Budgeted, Activity and Balance, and each open account's cleared and
// uncleared balance, to the cent. The CSV judge (math-judge.ts) can't see Available to Budget or cleared balances;
// this can. Dollar Duty's side is read from the folder desktop saved, so both describe the same data.
//
// `compareResult` is the judge itself, with the month it is judged at given by the caller: the golden replay passes the
// month a case fixes (test/golden.test.ts), so a golden does not change as today's date does.

import { dayAt } from '../../src/engine/budget/model';
import { readBudget } from '../../src/engine/budget/view/view';
import { openFolder } from '../../src/engine/sync';
import { nodeIO } from './node-io';
import type { OracleResult } from './oracle-types';

/** The id desktop's model gives its built-in uncategorised row (UncategorizedMasterCategory's sub-category). */
const DESKTOP_UNCATEGORIZED = 'Category/__UncategorizedSub__';
const cents = (n: unknown) => Math.round(Number(n ?? 0) * 100);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Wed Jul 1 2026" (as desktop writes it) → "2026-07". */
const monthOf = (s: string) => {
  const [, mon, , year] = s.split(' ');
  return `${year}-${String(MONTHS.indexOf(mon) + 1).padStart(2, '0')}`;
};

export interface Compared {
  cells: number;
  problems: string[];
}

/** Desktop's `result` against Dollar Duty's screens for `folder`, judged at the month the phone is in (`month`, "yyyy-mm"). */
export async function compareResult(folder: string, result: OracleResult, month: string): Promise<Compared> {
  const loaded = await openFolder(nodeIO, folder, { as: 'phone' });
  const shown = readBudget(loaded.entities, undefined, undefined, month);
  const problems: string[] = [];
  let cells = 0;
  const same = (what: string, desktop: unknown, ours: unknown) => {
    cells++;
    if (cents(desktop) !== cents(ours))
      problems.push(`${what}: desktop ${cents(desktop) / 100}, Dollar Duty ${cents(ours) / 100}`);
  };

  // Desktop's rows by the id the oracle reports. Without one (an older oracle build), by the name desktop's model
  // gives them, from the folder's own entities: hidden ones are stored as "<master> ` <name> ` <id>" and are not in the
  // screens' category list, but they still have a row each month. A name two categories share can't be judged.
  // The uncategorised row has no name.
  const idsByName = new Map<string | null, string[]>();
  for (const e of loaded.entities.values())
    if (e.entityType === 'category' && !e.isTombstone)
      idsByName.set(String(e.name ?? ''), [...(idsByName.get(String(e.name ?? '')) ?? []), e.entityId]);
  idsByName.set(null, ['Category/__Uncategorized__']);
  const ambiguous = new Set<string>();
  const categoryOf = (dc: { id?: string | null; name: string | null }) => {
    if (dc.id) return dc.id;
    const ids = idsByName.get(dc.name) ?? [];
    if (ids.length > 1) ambiguous.add(String(dc.name));
    return ids.length === 1 ? ids[0] : undefined;
  };

  const ours = new Map(shown.months.map((m) => [m.month, m]));
  // The ids desktop has a row for, by month: the reverse of the loop below, so a row Dollar Duty shows and desktop does
  // not is caught too (a golden control drops one). Empty for an oracle build that reports no ids, which cannot judge it.
  const desktopIds = new Map<string, Set<string>>();
  for (const dm of result.months) {
    const month = monthOf(dm.month);
    const m = ours.get(month);
    // Desktop keeps months Dollar Duty never shows (before the first one budgeted); only shown months are judged.
    if (!m) continue;
    same(`${month} Available to Budget`, dm.available, m.availableToBudget);
    const ids = new Set<string>();
    desktopIds.set(month, ids);
    for (const dc of dm.categories as {
      id?: string | null;
      name: string | null;
      budgeted: number;
      spent: number;
      balance: number;
    }[]) {
      // Desktop's built-in uncategorised row has an id of its own, and no entity in the files.
      const id = dc.id === null || dc.id === DESKTOP_UNCATEGORIZED ? 'Category/__Uncategorized__' : categoryOf(dc);
      if (id) ids.add(id);
      const row = id ? m.categories[id] : undefined;
      if (!row) {
        if (cents(dc.budgeted) || cents(dc.spent) || cents(dc.balance))
          problems.push(`${month} ${dc.name ?? 'Uncategorized'}: desktop has a row with money, Dollar Duty none`);
        continue;
      }
      const [budgeted, activity, balance] = row;
      same(`${month} ${dc.name ?? 'Uncategorized'} Budgeted`, dc.budgeted, budgeted);
      // Desktop's `spent` is positive when money went out (an inflow into a category makes it negative); Activity
      // on the screen has the opposite sign.
      same(`${month} ${dc.name ?? 'Uncategorized'} Activity`, -dc.spent, activity);
      same(`${month} ${dc.name ?? 'Uncategorized'} Balance`, dc.balance, balance);
    }
  }
  // A category with money that desktop's own model does not have at all is a disagreement the loop above cannot see.
  for (const [month, m] of ours) {
    const ids = desktopIds.get(month);
    if (!ids?.size) continue;
    for (const [id, row] of Object.entries(m.categories)) {
      if (ids.has(id)) continue;
      const [budgeted, activity, balance] = row;
      if (cents(budgeted) || cents(activity) || cents(balance))
        problems.push(`${month} ${id}: Dollar Duty has a row with money, desktop none`);
    }
  }
  // A closed account is not in the open list but is on the phone's own Hidden Accounts list, balances and all.
  const everyAccount = [...shown.accounts, ...shown.hiddenAccounts];
  for (const da of result.accounts) {
    const named = everyAccount.filter((x) => x.name === da.name);
    if (!da.id && named.length > 1) {
      problems.push(
        `account ${da.name}: more than one account is named so, and desktop's report has no id to tell them apart`,
      );
      continue;
    }
    const a = da.id ? everyAccount.find((x) => x.id === da.id) : named[0];
    if (!a) {
      if (cents(da.working))
        problems.push(`account ${da.name}: desktop ${cents(da.working) / 100}, Dollar Duty has no such account`);
      continue;
    }
    same(`account ${da.name} cleared`, da.cleared, a.cleared);
    same(`account ${da.name} uncleared`, da.uncleared, a.uncleared);
  }
  for (const name of ambiguous)
    problems.push(
      `category ${name}: more than one category is named so, and desktop's report has no id to tell them apart`,
    );
  return { cells, problems };
}

/** The judge as the Mac-side checks run it: at the month this machine's clock is in. */
export async function compareWithOracle(folder: string, result: OracleResult): Promise<Compared> {
  return compareResult(folder, result, dayAt(Date.now()).slice(0, 7));
}
