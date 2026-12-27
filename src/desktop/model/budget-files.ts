// Open a budget's file list, as plain functions: which places it starts from, the path over the list, the order of the
// rows, what the search finds and how a day is said (app/BudgetChooser.tsx draws it).
import type { Choice } from '../../engine/budget/session';
import { type Sort, sortRows } from './sort';

/** Where a list is read from, as Budgets.find takes it: undefined is the YNAB folder's list (every budget in it and one
 *  folder inside it, with dates), "/" the top of the storage, else a folder's path. */
export type Where = string | undefined;

/** A place at the side: a list to start from. Another one (a second storage, a shared folder) is another entry here. */
export interface Place {
  name: string;
  at: Where;
}
export const PLACES: readonly Place[] = [
  { name: 'YNAB folder', at: undefined },
  { name: 'Dropbox', at: '/' },
];

/** The place `at` is in: the place itself, or the deepest one it is a folder of. */
export function placeOf(at: Where, places: readonly Place[] = PLACES): Place {
  const inside = (p: Place) =>
    p.at === undefined || at === undefined ? p.at === at : p.at === '/' || at === p.at || at.startsWith(`${p.at}/`);
  return places.filter(inside).sort((a, b) => (b.at ?? '').length - (a.at ?? '').length)[0] ?? places[0];
}

export interface Step {
  name: string;
  at: Where;
  /** Stands for the folders left out of a long path: it goes to the last of them. */
  cut?: boolean;
}

/** The path over the list, its place first and the folder itself last. Over four steps, the middle ones fold into one. */
export function pathSteps(at: Where, places: readonly Place[] = PLACES): Step[] {
  const place = placeOf(at, places);
  const steps: Step[] = [{ name: place.name, at: place.at }];
  if (at !== undefined && place.at !== undefined) {
    const base = place.at === '/' ? '' : place.at;
    const names = at.slice(base.length).split('/').filter(Boolean);
    steps.push(...names.map((name, i) => ({ name, at: `${base}/${names.slice(0, i + 1).join('/')}` })));
  }
  if (steps.length <= 4) return steps;
  return [steps[0], { ...steps[steps.length - 3], cut: true }, ...steps.slice(-2)];
}

/** The order a list opens in: newest edit first where there are dates, by name in a browsed folder. */
export const naturalSort = (at: Where): NonNullable<Sort> =>
  at === undefined ? { key: 'edited', dir: 'desc' } : { key: 'name', dir: 'asc' };

/** The rows in order, budgets before folders: a budget is what is being looked for. One with no date comes last by date. */
export function orderedChoices(choices: readonly Choice[], sort: Sort): Choice[] {
  const rows = sortRows([...choices], sort, {
    name: (c) => c.name,
    edited: (c) => (c.edited ? Date.parse(c.edited) : ''),
  });
  return [...rows.filter((c) => c.kind === 'budget'), ...rows.filter((c) => c.kind === 'folder')];
}

/** The rows whose name, or whose folder as `folder` words it, holds what is typed. */
export function matchingChoices(choices: readonly Choice[], query: string, folder: (c: Choice) => string): Choice[] {
  const q = query.trim().toLocaleLowerCase();
  return q ? choices.filter((c) => `${c.name}\n${folder(c)}`.toLocaleLowerCase().includes(q)) : [...choices];
}

/** The day a budget was last edited, under the Edited head: "Today", "Yesterday", "3 days ago", "12 Mar 2026" in the
 *  browser's own form, as the phone's "Edited …" line counts them; "" when it isn't known. */
export function editedDay(iso: string | null, now = new Date()): string {
  if (!iso) return '';
  const then = new Date(iso);
  const day = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  const days = day(now) - day(then);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
