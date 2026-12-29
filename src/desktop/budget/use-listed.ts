// What the Budget page lists: its groups and categories through the filter or a custom view, the search, and which groups
// are shut.
import { useMemo, useState } from 'react';
import type { BudgetView } from '../../engine/budget/session';
import { type Category, type Month, UNCATEGORIZED } from '../../engine/budget/model';
import {
  cardsOwe,
  chosenView,
  FILTERS,
  type FilterId,
  passesFilter,
  VIEW_WORDS,
  viewCategories,
} from '../../engine/budget/plan';
import { cellOf } from '../../engine/budget/totals';
import { foldAllShuts } from '../../engine/budget/view';
import { remember } from '../data/choices';
import { useBudgetFilter } from '../data/progress-bars';
import { overspentCount } from '../model/attention';
import { showsUncategorized } from '../model/budget-grid';
import { categoryMatches, narrowedWords } from '../model/category-search';
import { hiddenArrow, hiddenListedOpen, rowOpenAfterFoldAll } from '../model/hidden-row';
import { shownFilter } from './BudgetFilter';
import { UNCATEGORIZED_GROUP_NAME, UNCATEGORIZED_NAME } from './uncategorized';
import { stored } from './stored';

const HIDDEN_KEY = 'dd.desktop.showHidden';
/** The hidden categories' name, for the search: they are listed under it. */
const HIDDEN_NAME = 'Hidden Categories';
const NONE_SHUT: Set<string> = new Set();

export function useListed(
  view: BudgetView,
  months: Month[],
  inspected: Month | undefined,
  search: string,
  setSearch: (search: string) => void,
) {
  const [kept, setFilter] = useBudgetFilter();
  // The phone's filter may be one desktop doesn't offer: All here, and the phone keeps its choice.
  // The target filters only for a budget with targets.
  const hasTargets = Object.keys(view.targets ?? {}).length > 0;
  const choice = shownFilter(kept, hasTargets, view.customViews.views);
  // A custom view lists its own categories (viewCategories), whatever their figures: the built-in filter is then All.
  const custom = chosenView(choice, view.customViews.views);
  const filter: FilterId = custom ? 'all' : (choice as FilterId);
  const customIds = useMemo(() => (custom ? viewCategories(custom, view.groups) : null), [custom, view.groups]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [showHidden, setShowHidden] = useState(() => stored(HIDDEN_KEY) === '1');
  const shut = search.trim() ? NONE_SHUT : collapsed;
  const hiddenOpen = hiddenListedOpen(showHidden, search);
  // Desktop's Uncategorized row, listed first while a month shown has uncategorised activity or money, so the rows add up
  // to the header's Available; the filter and search choose it as they choose any category.
  // What each card owes, by its payment category: the filters' Underfunded and Overfunded read it, as Auto-Assign does.
  // The month the filter reads: the selected one, as the Inspector and the bars do (without this, it read any month shown,
  // so overspending settled in a past month counted on the Overspent chip and the count moved as the months scrolled).
  const filterMonths = inspected ? [inspected] : months;
  const owed = useMemo(() => (view.rules === 'nynab' ? cardsOwe(view.accounts) : {}), [view.rules, view.accounts]);
  const uncategorized =
    showsUncategorized(months, view.currency) &&
    !custom &&
    (filter === 'all' ||
      filterMonths.some((m) =>
        passesFilter(filter, cellOf(m, UNCATEGORIZED), view.currency, m.targets?.[UNCATEGORIZED]),
      )) &&
    categoryMatches(search, UNCATEGORIZED_GROUP_NAME, UNCATEGORIZED_NAME);
  // The budget's own groups: what Expand all and Collapse all act on. Hidden Categories is not one of them: its arrow is
  // the only way to list the hidden categories (as Finder's hidden files are asked for), so Expand all never opens it;
  // Collapse all shuts it with the rest.
  const groupIds = view.groups.map((g) => g.id);
  // Whichever of the two changes more, as the phone's menu offers it.
  const collapseAll = foldAllShuts(groupIds, collapsed);
  const foldAll = (shut: boolean) => {
    setCollapsed(new Set(shut ? groupIds : []));
    if (rowOpenAfterFoldAll(showHidden, shut) !== showHidden) chooseHidden(false);
  };
  // A caret opens or shuts its group; ⌥-clicked, every group, as Finder's disclosure triangles do.
  const toggle = (id: string, every = false) => {
    if (every) return foldAll(!collapsed.has(id));
    setCollapsed((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };
  // The filter keeps a category when the selected month has it (filterMonths; passesFilter reads the engine's three figures per cell, and
  // a card's payment category what the card owes); the search keeps the categories and master categories its terms find,
  // as the register's search finds transactions.
  const inView = (c: Category) =>
    customIds
      ? customIds.has(c.id)
      : filter === 'all' ||
        filterMonths.some((m) =>
          passesFilter(filter, cellOf(m, c.id), view.currency, m.targets?.[c.id], owed[c.id], m.bills?.[c.id]?.short),
        );
  const narrowed = choice !== 'all' || search.trim() !== '';
  const groups = view.groups
    .map((g) => ({
      ...g,
      categories: g.categories.filter((c) => inView(c) && categoryMatches(search, g.name, c.name)),
    }))
    .filter((g) => !narrowed || g.categories.length > 0);
  const listed = groups.reduce((n, g) => n + g.categories.length, 0) + (uncategorized ? 1 : 0);
  const hiddenListed = view.hiddenCategories.filter((c) => inView(c) && categoryMatches(search, HIDDEN_NAME, c.name));
  // The hidden categories are listed while their row is open, and while a search finds any: what was searched for shows,
  // as it does inside a shut group, and the row is as it was once the search is cleared (hiddenOpen, above).
  // What chose the list, in words: the filter's, or the view's own name.
  const filterName = custom
    ? { label: custom.name, detail: VIEW_WORDS.detail(customIds?.size ?? 0) }
    : FILTERS.find((f) => f.id === filter);
  // Under a filter or search, what the inspector's month figures add up: the categories listed, the hidden ones while shown.
  const viewed = narrowed
    ? {
        ids: [
          ...(uncategorized ? [UNCATEGORIZED] : []),
          ...groups.flatMap((g) => g.categories.map((c) => c.id)),
          ...(hiddenOpen ? hiddenListed.map((c) => c.id) : []),
        ],
        name:
          choice !== 'all' && filterName
            ? search.trim()
              ? `${filterName.label}, searched`
              : filterName.label
            : 'Search',
      }
    : undefined;
  // The Overspent chip's count: the categories it lists in the selected month (search aside), Uncategorized and, while shown, the hidden ones too.
  const overspent = overspentCount(
    filterMonths,
    [
      UNCATEGORIZED,
      ...view.groups.flatMap((g) => g.categories.map((c) => c.id)),
      ...(showHidden ? view.hiddenCategories.map((c) => c.id) : []),
    ],
    view.currency,
  );
  // The Hidden Categories row's arrow (and ⇧⌘.): whether the hidden categories are listed, kept in this browser.
  function chooseHidden(on: boolean) {
    setShowHidden(on);
    remember(HIDDEN_KEY, on);
  }
  // Its ⌥-click, as any group's: open, it shuts every group; shut, it opens the budget's own (Expand all).
  const toggleHidden = (every = false) => {
    const next = hiddenArrow(showHidden, every);
    if ('foldAll' in next) foldAll(next.foldAll);
    else chooseHidden(next.rowOpen);
  };

  const words = narrowedWords(listed, search, choice !== 'all' && filterName ? filterName : undefined);
  // The way back: its words name only what is cutting the list down (a search, the filter, or both).
  const clearNarrowing = () => {
    setSearch('');
    setFilter('all');
  };

  return {
    choice,
    setFilter,
    hasTargets,
    groups,
    uncategorized,
    listed,
    /** The hidden categories the filter and the search leave, listed while `hiddenOpen`. */
    hiddenListed,
    hiddenOpen,
    showHidden,
    chooseHidden,
    toggleHidden,
    /** The groups drawn shut: none during a search, which shows what it finds inside them. */
    shut,
    toggle,
    collapseAll,
    foldAll,
    /** A filter or a search cuts the list down: what it says of that, and the way back. */
    narrowed,
    words,
    clearNarrowing,
    /** Nothing is overspent: an empty list that is good news. */
    allCovered: filter === 'overspent' && !search.trim(),
    /** Under a filter or search, what the inspector's month figures add up. */
    viewed,
    overspent,
  };
}

export type Listed = ReturnType<typeof useListed>;
