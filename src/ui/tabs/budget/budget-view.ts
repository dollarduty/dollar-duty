// What the Budget screen can show of a month, besides desktop's own numbers: which categories are in view
// (filters), whether each row draws a progress bar, and whether amounts are hidden. All of it is worked out
// from the three numbers desktop already shows per category (budgeted, activity, available), so a filter or
// bar can never disagree with the desktop. Kept on this phone only; none of it is written to the budget.
import {
  type Bills,
  type Category,
  type CategoryMonth,
  type Currency,
  type Month,
  roundAmount,
  type TargetProgress,
  UNCATEGORIZED,
} from '../../../engine/budget/model';
import { categoryMatches } from '../../../engine/budget/view';
import {
  type FilterId,
  FILTERS,
  isViewChoice,
  passesFilter,
  TARGET_FILTERS,
  type ViewChoice,
} from '../../../engine/budget/plan';
import type { TabChoices } from './tab-choices';

export { type FilterId, FILTERS, passesFilter, TARGET_FILTERS };

export interface BudgetPrefs {
  bars: boolean;
  hideAmounts: boolean;
  /** A built-in filter, or a custom view (`view:<id>`): one choice for both views (desktop/data/progress-bars.ts). */
  filter: ViewChoice;
}

/** The Budget tab's choices as the settings kept them; anything unknown or missing falls back to the default. */
export function readPrefs(saved: Omit<TabChoices, 'collapsed'>): BudgetPrefs {
  return {
    bars: saved.bars === true,
    hideAmounts: saved.hideAmounts === true,
    filter: isViewChoice(saved.filter) ? saved.filter : 'all',
  };
}

// A summary line's figure, in the engine so both views sign it alike (UI-35).
export { summaryPart } from '../../../engine/budget/plan';

/** The month to open on: the one picked if the budget has it, else this month or the latest before it, else the first. */
export function chooseMonth(
  months: Pick<Month, 'month'>[],
  picked: string | null,
  thisMonth: string,
): string | undefined {
  return (
    (picked && months.find((m) => m.month === picked)?.month) ??
    [...months].reverse().find((m) => m.month <= thisMonth)?.month ??
    months[0]?.month
  );
}

/** The categories of a budget, grouped in order, without the Income group. */
export function groupCategories<C extends { group: string; income?: boolean }>(categories: C[]): [string, C[]][] {
  const map = new Map<string, C[]>();
  for (const c of categories) if (!c.income) map.set(c.group, [...(map.get(c.group) ?? []), c]);
  return [...map.entries()];
}

export interface GroupRows<C> {
  group: string;
  rows: { c: C; v: CategoryMonth }[];
  /** Totals over every category in the group, whatever the filter hides: group totals stay the desktop's. */
  budgeted: number;
  /** The group's total outflows, negative when money went out (sum of each row's activity). */
  outflows: number;
  available: number;
  /** Categories in the group with a negative balance, whatever the filter hides: a total can hide one. */
  overspent: number;
}

/**
 * The groups on screen under a filter and/or search: a filter or search hides categories, and any group left empty,
 * but never changes a total. A master group stays when any of its categories matches the search (Toolkit's Add
 * Category Filter, github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/filter-categories/index.jsx).
 */
export function visibleGroups<C extends { id: string; name?: string }>(
  groups: [string, C[]][],
  categories: Record<string, CategoryMonth>,
  filter: FilterId,
  currency: Currency,
  targets?: Record<string, TargetProgress>,
  /** cardsOwe's, on new YNAB's rules: what Underfunded and Overfunded read for a card's payment category. */
  owed: Record<string, number> = {},
  /** A custom view's categories (viewCategories): only these are listed, and the filter is All. */
  only?: Set<string>,
  /** The categories' search, as desktop's (engine/budget/view/category-search.ts). */
  search = '',
  /** Month.bills, on new YNAB's rules: Underfunded reads them too. */
  bills?: Record<string, Bills>,
): GroupRows<C>[] {
  const searching = search.trim() !== '';
  return groups
    .map(([group, cats]) => {
      const all = cats.map((c) => ({ c, v: categories[c.id] ?? ([0, 0, 0] as CategoryMonth) }));
      return {
        group,
        rows: all.filter(
          (r) =>
            (only
              ? only.has(r.c.id)
              : passesFilter(filter, r.v, currency, targets?.[r.c.id], owed[r.c.id], bills?.[r.c.id]?.short)) &&
            categoryMatches(search, group, r.c.name ?? ''),
        ),
        // Rounded as the engine rounds a month's sums, so a group never shows a floating-point remainder (UI-34).
        budgeted: roundAmount(
          all.reduce((sum, r) => sum + r.v[0], 0),
          currency.digits,
        ),
        outflows: roundAmount(
          all.reduce((sum, r) => sum + r.v[1], 0),
          currency.digits,
        ),
        available: roundAmount(
          all.reduce((sum, r) => sum + r.v[2], 0),
          currency.digits,
        ),
        overspent: all.filter((r) => passesFilter('overspent', r.v, currency)).length,
      };
    })
    .filter((g) => g.rows.length > 0 || (filter === 'all' && !only && !searching));
}

/** Desktop's built-in Uncategorized row (UncategorizedMasterCategory): one synthetic category under a group of its own. */
export const UNCATEGORIZED_CATEGORY: Category = {
  id: UNCATEGORIZED,
  name: 'Uncategorized',
  group: 'Uncategorized Transactions',
  income: false,
};

/**
 * Desktop's Uncategorized group, or null while there is no uncategorised money to show. It carries no entity, so it is built beside the real
 * groups rather than from `view.categories`, and never reaches the pickers.
 */
export function uncategorizedGroup(
  categories: Record<string, CategoryMonth>,
  filter: FilterId,
  currency: Currency,
  search = '',
): GroupRows<Category> | null {
  const v = categories[UNCATEGORIZED];
  if (!v) return null;
  if (!categoryMatches(search, UNCATEGORIZED_CATEGORY.group, UNCATEGORIZED_CATEGORY.name)) return null;
  // Shown while there is uncategorised spending or a carried uncategorised balance; never an empty row.
  if (currency.sign(v[1]) === 0 && currency.sign(v[2]) === 0) return null;
  if (!passesFilter(filter, v, currency)) return null;
  return {
    group: UNCATEGORIZED_CATEGORY.group,
    rows: [{ c: UNCATEGORIZED_CATEGORY, v }],
    budgeted: v[0],
    outflows: v[1],
    available: v[2],
    overspent: currency.sign(v[2]) < 0 ? 1 : 0,
  };
}

/**
 * Every group the Budget list can fold away, by name: the real master categories (Income has no fold), then
 * Uncategorized and Hidden Categories, which the list draws beside them. Collapse All folds all of these.
 */
export function collapsibleGroups(categories: Category[], hidden: Category[]): string[] {
  const real = categories.filter((c) => !c.income).map((c) => c.group);
  return [...new Set([UNCATEGORIZED_CATEGORY.group, ...real, ...(hidden.length > 0 ? ['Hidden Categories'] : [])])];
}

/** Desktop's Hidden Categories group, or null when nothing is hidden. Its totals stay the desktop's. */
/** What the hidden categories' header says: every one of them, whatever a search or filter leaves out. */
export const hiddenWords = (count: number) => `${count} hidden ${count === 1 ? 'category' : 'categories'}`;

export function hiddenGroup(
  hidden: Category[],
  categories: Record<string, CategoryMonth>,
  filter: FilterId,
  currency: Currency,
  targets?: Record<string, TargetProgress>,
  only?: Set<string>,
  search = '',
): GroupRows<Category> | null {
  if (hidden.length === 0) return null;
  return (
    visibleGroups([['Hidden Categories', hidden]], categories, filter, currency, targets, {}, only, search)[0] ?? null
  );
}

/** One of a month's overspent categories, for the Cover bar and its list: credit when new YNAB marks it owed on a card. */
export interface OverspentRow {
  c: Category;
  v: CategoryMonth;
  credit: boolean;
}

/**
 * The month's overspent categories, in the budget's order: the visible ones, then the hidden ones (hidden categories stay
 * in the month's totals). Income is not a category to cover, and Uncategorized has no category entity to move money in.
 */
export function overspentCategories(
  categories: Category[],
  month: Record<string, CategoryMonth>,
  hidden: Category[] = [],
): OverspentRow[] {
  const rows: OverspentRow[] = [];
  for (const c of [...categories, ...hidden]) {
    if (c.income) continue;
    const v = month[c.id];
    if (v && v[2] < 0) rows.push({ c, v, credit: v[3] === 'credit' });
  }
  return rows;
}
