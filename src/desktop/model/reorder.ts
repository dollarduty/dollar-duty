// Where a category or master category dragged in the budget's category column goes, as Actual's drag and drop places
// it (budget/BudgetTable onReorderCategory/onReorderGroup): before the row it is dropped on, or after it when dropped
// on the row's lower half. The engine decides whether the move is one desktop allows (Pre-YNAB Debt's categories stay
// in it, Hidden is hiding) and changes nothing when the place is the same.
import type { CategoryGroup } from '../../engine/budget/model';
import type { Change } from '../../engine/budget/changes';

export type Dragged = { category: string } | { group: string };
/** The row dropped on: a category, or a master category's own row. */
export type Over = { category: string } | { group: string };

export function dropChange(groups: CategoryGroup[], dragged: Dragged, over: Over, below: boolean): Change | null {
  if ('group' in dragged) {
    // A master category goes among the master categories; dropped on a category, it takes that category's group's place.
    const target =
      'group' in over ? over.group : groups.find((g) => g.categories.some((c) => c.id === over.category))?.id;
    if (!target || target === dragged.group) return null;
    const others = groups.filter((g) => g.id !== dragged.group);
    const at = others.findIndex((g) => g.id === target) + (below && 'group' in over ? 1 : 0);
    return { moveGroup: dragged.group, before: others[at]?.id ?? null };
  }
  if ('category' in over && over.category === dragged.category) return null;
  const group =
    'group' in over
      ? groups.find((g) => g.id === over.group)
      : groups.find((g) => g.categories.some((c) => c.id === over.category));
  if (!group) return null;
  const others = group.categories.filter((c) => c.id !== dragged.category);
  // On a master category's row: to the top of it.
  const at = 'group' in over ? 0 : others.findIndex((c) => c.id === over.category) + (below ? 1 : 0);
  return { moveCategory: dragged.category, masterId: group.id, before: others[at]?.id ?? null };
}

/**
 * An account dragged in the sidebar: before the one it is dropped on, or after it on the lower half. `accounts` are the
 * open ones in the budget's order; the engine places it among every account, closed ones too, as desktop's list does.
 */
export function accountDrop(accounts: { id: string }[], dragged: string, over: string, below: boolean): Change | null {
  if (dragged === over) return null;
  const others = accounts.filter((a) => a.id !== dragged);
  const at = others.findIndex((a) => a.id === over);
  if (at < 0) return null;
  return { moveAccount: dragged, before: others[at + (below ? 1 : 0)]?.id ?? null };
}
