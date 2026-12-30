// The field a new group or category is named in, in the budget's names column: what it lets through and when it closes.
// Adding one changes the budget's structure on every device and in YNAB 4, so it is done only on purpose (Enter or Add);
// leaving the field never adds one, and never throws away a name typed into it. The engine checks the name again
// (categories.ts addGroup, addCategory).
import { categoryNameProblem } from '../../engine/budget/changes';

export type NewKind = 'group' | 'category';

/**
 * Whether Add may send the name, and why not in words when the name has something wrong with it. An empty field just
 * can't be added. `taken` are the names it must differ from: every group's, or the categories' of the group it goes in.
 */
export function newNameCheck(
  kind: NewKind,
  name: string,
  taken: readonly string[],
  within?: string,
): { ready: boolean; problem: string | null } {
  const n = name.trim();
  if (!n) return { ready: false, problem: null };
  // The engine's words, as the phone shows them, with "group" for a group.
  const engine = categoryNameProblem(n, kind === 'group');
  const problem = kind === 'group' ? (engine?.replace(/\bcategory\b/, 'group') ?? null) : engine;
  if (problem) return { ready: false, problem };
  if (taken.some((t) => t.trim().toLowerCase() === n.toLowerCase()))
    return { ready: false, problem: `There’s already a ${kind} called “${n}”${within ? ` in ${within}` : ''}` };
  return { ready: true, problem: null };
}

/** Leaving the field (a click elsewhere, Tab away): an empty one closes; one holding a name stays open until Add or Cancel. */
export const newNameOnLeave = (name: string): 'close' | 'stay' => (name.trim() ? 'stay' : 'close');

/**
 * What the field does once Add or Enter has sent a name: it closes, for a category as for a group, so the new one can be
 * shown where it went. One Add is one category or group; another takes another Add. A name the budget didn't save stays
 * in the field, so it is never lost.
 */
export const newNameAfterAdd = (_kind: NewKind, saved: boolean): 'close' | 'keep' => (saved ? 'close' : 'keep');

/** Whether a group takes new categories (its ⊕, and its name's card with Delete and a name to type over): Pre-YNAB Debt's are its accounts'. Uncategorized and Income aren't groups here. */
export const takesCategories = (group: { debt: boolean }): boolean => !group.debt;

/** What the last add made: the one id in `after` that wasn't in `before`, so the page can show where it went. */
export function addedOne(before: readonly string[], after: readonly string[]): string | null {
  const had = new Set(before);
  const fresh = after.filter((id) => !had.has(id));
  return fresh.length === 1 ? fresh[0] : null;
}

/**
 * Add category from a register's category field, as YNAB 4's register offers it: what was typed, read as
 * "Group: Category" when it names a group, starts the new category's group
 * and name; otherwise the name is what was typed and the group the first that takes categories. `groups` are the
 * groups in budget order.
 */
export function newCategoryFrom(
  typed: string,
  groups: readonly { id: string; name: string; debt: boolean }[],
): { groupId: string | null; name: string } {
  const open = groups.filter(takesCategories);
  const t = typed.trim();
  const colon = t.indexOf(':');
  if (colon > 0) {
    const group = open.find((g) => g.name.trim().toLowerCase() === t.slice(0, colon).trim().toLowerCase());
    if (group) return { groupId: group.id, name: t.slice(colon + 1).trim() };
  }
  return { groupId: open[0]?.id ?? null, name: t };
}
