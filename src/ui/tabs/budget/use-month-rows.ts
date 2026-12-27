// The categories a month lists: its groups, through the filter or custom view and the search.
import { useMemo } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import { cardsOwe, chosenView, type FilterId, VIEW_WORDS, viewCategories } from '../../../engine/budget/plan';
import type { Month } from '../../../engine/budget/model';
import { narrowedWords } from '../../../engine/budget/view';
import {
  type BudgetPrefs,
  FILTERS,
  groupCategories,
  hiddenGroup,
  uncategorizedGroup,
  visibleGroups,
} from './budget-view';

/** What of the budget a month's page draws. */
export type MonthSource = Pick<BudgetView, 'months' | 'categories' | 'hiddenCategories' | 'currency' | 'today'> &
  Partial<Pick<BudgetView, 'rules' | 'accounts' | 'customViews' | 'groups' | 'targets'>>;

export function useMonthRows(view: MonthSource, summary: Month, prefs: BudgetPrefs, search: string) {
  const groups = useMemo(() => groupCategories(view.categories), [view.categories]);

  // A filter hides categories, and with them any group left empty; group totals stay the desktop's.
  // What each card owes, by its payment category: Underfunded and Overfunded read it, as desktop's and Auto-Assign do.
  const owed = useMemo(
    () => (view.rules === 'nynab' ? cardsOwe(view.accounts ?? []) : {}),
    [view.rules, view.accounts],
  );
  // A custom view lists its own categories (viewCategories), whatever their figures; a view since deleted lists them all.
  const custom = chosenView(prefs.filter, view.customViews?.views ?? []);
  const only = useMemo(() => (custom ? viewCategories(custom, view.groups ?? []) : undefined), [custom, view.groups]);
  const filter: FilterId = FILTERS.some((f) => f.id === prefs.filter) ? (prefs.filter as FilterId) : 'all';
  const debtIds = useMemo(
    () => new Set((view.groups ?? []).filter((g) => g.debt).flatMap((g) => g.categories.map((c) => c.id))),
    [view.groups],
  );
  const shown = visibleGroups(
    groups,
    summary.categories,
    filter,
    view.currency,
    summary.targets,
    owed,
    only,
    search,
    summary.bills,
  );
  // Desktop's Uncategorized group sits first, before every real master category, when there is money in it; no view takes it.
  const uncategorized = only ? null : uncategorizedGroup(summary.categories, filter, view.currency, search);
  // The hidden categories sit last, after every real master category, under a quieter header that counts them.
  const hiddenRows = hiddenGroup(
    view.hiddenCategories,
    summary.categories,
    filter,
    view.currency,
    summary.targets,
    only,
    search,
  );
  const groupsInView = [...(uncategorized ? [uncategorized] : []), ...shown, ...(hiddenRows ? [hiddenRows] : [])];
  const q = search.trim();
  const listed = groupsInView.reduce((n, g) => n + g.rows.length, 0);
  const filterName = custom
    ? { label: custom.name, detail: VIEW_WORDS.detail(only?.size ?? 0) }
    : FILTERS.find((f) => f.id === filter && filter !== 'all');
  const words = q ? narrowedWords(listed, search, filterName) : null;
  return {
    groupsInView,
    hiddenRows,
    /** The groups' cards: their payment categories can't be deleted. */
    debtIds,
    q,
    listed,
    words,
    /** The filter's or custom view's name, when one is on. */
    filterLabel: custom ? custom.name : filter === 'all' ? null : FILTERS.find((f) => f.id === filter)?.label,
  };
}

export type MonthRows = ReturnType<typeof useMonthRows>;
