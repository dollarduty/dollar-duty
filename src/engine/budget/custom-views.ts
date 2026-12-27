// Custom views, new YNAB's "Views": a named set of categories the Budget screen lists, beside the built-in filters (All,
// Overspent, Underfunded…). Kept beside the budget for every device (sync/entries-file.ts), never in YNAB 4's files, and
// they change no figure: they only choose which rows show.
//
// Better than YNAB's, which keeps a list of categories only: a view may take a whole group, so a category added to that
// group later is in the view too. One entry, ORDER_KEY, holds the order of the chips (the built-in filters' and the views'),
// as YNAB's Manage Views reorders them all; All is always first.
import { FILTERS, type FilterId } from './filters';
import type { Entries } from '../sync';

/** A custom view: its name, the whole groups it takes and the categories it takes besides, by id. */
export interface CustomView {
  id: string;
  name: string;
  groups: string[];
  categories: string[];
}

/** What a view's entry holds in the views files: the view, less its id, which is the entry's key. */
export type CustomViewValue = Omit<CustomView, 'id'>;

/** The entry holding the chips' order: ViewChoice ids, All aside. Not a view id: a view's id is never '#…'. */
export const ORDER_KEY = '#order';

/** What the Budget screen lists: a built-in filter, or a custom view by its id. */
export type ViewChoice = FilterId | `view:${string}`;

export const viewChoice = (id: string): ViewChoice => `view:${id}`;
/** The custom view's id in a choice, or null for a built-in filter. */
export const customViewId = (choice: string): string | null => (choice.startsWith('view:') ? choice.slice(5) : null);

/** A budget's views as the screens use them: in their chips' order, and that order with the built-in filters' too. */
export interface CustomViews {
  views: CustomView[];
  /** Every choice in the order its chip is drawn, All first: built-in filters and views alike. */
  order: ViewChoice[];
}

/** The longest name a view takes: a chip, not a sentence. */
export const VIEW_NAME_MAX = 40;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

/** A view read from its entry, or null when it is removed or not one this version can read. */
export function parseView(id: string, value: unknown): CustomView | null {
  if (!value || typeof value !== 'object' || id.startsWith('#')) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== 'string' || !v.name.trim()) return null;
  return { id, name: v.name, groups: strings(v.groups), categories: strings(v.categories) };
}

/** The views in effect, in their chips' order: the order kept, then any view it doesn't name, oldest first. */
export function liveViews(entries: Entries | undefined): CustomViews {
  const found = Object.entries(entries ?? {})
    .map(([id, e]) => ({ view: parseView(id, e.value), stamp: e.stamp }))
    .filter((x): x is { view: CustomView; stamp: string } => x.view !== null)
    .sort((a, b) => (a.stamp === b.stamp ? (a.view.id < b.view.id ? -1 : 1) : a.stamp < b.stamp ? -1 : 1))
    .map((x) => x.view);
  const kept = strings(entries?.[ORDER_KEY]?.value);
  const known = new Set<string>([...FILTERS.map((f) => f.id), ...found.map((v) => viewChoice(v.id))]);
  const order: ViewChoice[] = ['all'];
  const add = (id: string) => {
    if (known.has(id) && !order.includes(id as ViewChoice)) order.push(id as ViewChoice);
  };
  for (const id of kept) add(id);
  // What the kept order doesn't name (a new view, a filter a later order left out) goes where it would have been: filters
  // in their own order, then views oldest first.
  for (const f of FILTERS) add(f.id);
  for (const v of found) add(viewChoice(v.id));
  const at = new Map(order.map((id, i) => [id, i]));
  const views = [...found].sort((a, b) => (at.get(viewChoice(a.id)) ?? 0) - (at.get(viewChoice(b.id)) ?? 0));
  return { views, order };
}

/** Whether a view lists a category: it takes the category, or the whole group the category is in. */
export const inCustomView = (view: Pick<CustomView, 'groups' | 'categories'>, categoryId: string, groupId: string | undefined): boolean =>
  view.categories.includes(categoryId) || (groupId !== undefined && view.groups.includes(groupId));

/** The categories a view lists, by id: those it takes, and every category of the groups it takes whole. */
export function viewCategories(view: Pick<CustomView, 'groups' | 'categories'>, groups: { id: string; categories: { id: string }[] }[]): Set<string> {
  const ids = new Set(view.categories);
  for (const g of groups) if (view.groups.includes(g.id)) for (const c of g.categories) ids.add(c.id);
  return ids;
}

/** The view a choice names, among `views`, or undefined for a built-in filter or a view since deleted. */
export const chosenView = (choice: string, views: CustomView[]): CustomView | undefined => {
  const id = customViewId(choice);
  return id === null ? undefined : views.find((v) => v.id === id);
};

/** Whether a kept choice reads as one: a built-in filter's id, or a view's. */
export const isViewChoice = (saved: unknown): saved is ViewChoice => typeof saved === 'string' && (FILTERS.some((f) => f.id === saved) || (saved.startsWith('view:') && saved.length > 5));

/** Why a view can't be saved as it is, or null: it needs a name no other view has, and something to list. */
export function viewProblem(name: string, picked: number, others: Pick<CustomView, 'name'>[]): string | null {
  const n = name.trim();
  if (!n) return VIEW_WORDS.needsName;
  if (n.length > VIEW_NAME_MAX) return VIEW_WORDS.tooLong;
  if (others.some((v) => v.name.trim().toLocaleLowerCase() === n.toLocaleLowerCase()) || FILTERS.some((f) => f.label.toLocaleLowerCase() === n.toLocaleLowerCase())) return VIEW_WORDS.taken(n);
  if (picked === 0) return VIEW_WORDS.needsCategories;
  return null;
}

/** A new view's id: random, never '#…'. */
export const newViewId = (random: () => number = Math.random): string => `v${Math.floor(random() * 36 ** 8).toString(36).padStart(8, '0')}`;

/** What both views say about custom views, as new YNAB's words, so the phone and desktop say the same thing. */
export const VIEW_WORDS = {
  views: 'Views',
  newView: 'New View',
  editView: 'Edit View',
  manageViews: 'Manage Views',
  deleteView: 'Delete View',
  newTitle: 'New Custom View',
  editTitle: 'Edit Custom View',
  intro: 'Choose a set of categories to include in this custom view.',
  name: 'View Name',
  namePlaceholder: 'Keep ’em short & sweet!',
  pick: 'Select the categories below to include.',
  /** A group's box, ticked: the whole group, and any category added to it later. */
  wholeGroup: 'The whole group, and any category added to it later',
  needsName: 'Give the view a name.',
  tooLong: `A view’s name takes at most ${VIEW_NAME_MAX} characters.`,
  taken: (name: string) => `There is already a view called “${name}”.`,
  needsCategories: 'Choose at least one category.',
  /** What a view's chip says on hover: its name and how many categories it lists. */
  detail: (count: number) => `${count} ${count === 1 ? 'category' : 'categories'} you chose`,
  deleteQuestion: (name: string) => `Delete the view “${name}”? Its categories stay as they are.`,
} as const;
