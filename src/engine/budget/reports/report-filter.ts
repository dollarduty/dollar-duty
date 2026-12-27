// A report's list filters (accounts, categories, payees). Each list either names what is shown, or shows everything but
// what is left out (`without`), so a category added later is never left out unasked. What a big one-off is excluded
// with, on the desktop and the phone; it changes what a report counts, never the budget.
import { HIDDEN_MASTER } from '../../core/schema';
import { type FilterList, NO_PAYEE, type Report, type ReportChoices, type ReportFilter, shows } from './reports';

export { shows };
export type { FilterList };

/** The filter's list as one string, to tell when it changes. */
export const listKey = (f: ReportFilter, list: FilterList): string =>
  `${f[list]?.join(',') ?? '*'}${f.without?.[list]?.length ? `-${f.without[list].join(',')}` : ''}`;

/** The filter leaving out `ids` alone of `list`, with none meaning nothing left out. */
export function leavingOut(f: ReportFilter, list: FilterList, ids: string[]): ReportFilter {
  const { [list]: _, ...others } = f.without ?? {};
  const without = ids.length ? { ...others, [list]: ids } : others;
  return { ...f, without: Object.keys(without).length ? without : undefined };
}

/** A tap on a list's item: what was shown is left out, what was not is shown. `every` is all the list's ids. */
export function toggleShown(f: ReportFilter, list: FilterList, id: string, every: string[]): ReportFilter {
  const out = f.without?.[list] ?? [];
  const only = f[list];
  if (out.includes(id))
    return {
      ...leavingOut(
        f,
        list,
        out.filter((x) => x !== id),
      ),
      [list]: only && !only.includes(id) ? [...only, id] : only,
    };
  if (!only) return leavingOut(f, list, [...out, id]);
  const next = only.includes(id) ? only.filter((x) => x !== id) : [...only, id];
  return { ...f, [list]: every.every((x) => next.includes(x)) ? null : next };
}

/** A tap on a list's "All": nothing shown when all was, else all of it. */
export const toggleAll = (f: ReportFilter, list: FilterList, all: boolean): ReportFilter => ({
  ...leavingOut(f, list, []),
  [list]: all ? [] : null,
});

const TRANSFER = 'Payee/Transfer:';
const payeeName = (choices: ReportChoices, id: string): string => {
  if (id.startsWith(TRANSFER))
    return `Transfer : ${choices.accounts.find((a) => a.id === id.slice(TRANSFER.length))?.name ?? ''}`;
  return choices.payees.find((p) => p.id === id)?.name || '[No Payee]';
};

/** Whether the budget has `id` for the filter's payees: a payee, or a transfer to one of its accounts. */
export const isPayee = (choices: ReportChoices, id: string): boolean =>
  id.startsWith(TRANSFER)
    ? choices.accounts.some((a) => a.id === id.slice(TRANSFER.length))
    : choices.payees.some((p) => p.id === id);

/** The items a payee filter lists: the payees, and any transfer a report's row left out, so it can be checked again. */
export const payeeItems = (choices: ReportChoices, f: ReportFilter): { id: string; name: string }[] => [
  ...choices.payees.map((p) => ({ id: p.id, name: p.name || '[No Payee]' })),
  ...(f.without?.payees ?? [])
    .filter((id) => id.startsWith(TRANSFER))
    .map((id) => ({ id, name: payeeName(choices, id) })),
];

type Row = { key: string; isGroup: boolean };
type By = 'category' | 'group' | 'payee';

/** What a spending report's row counts: a category, every category of a group, or the payees of its name. */
function rowIds(row: Row, by: By, choices: ReportChoices): { list: FilterList; ids: string[] } {
  const list = by === 'payee' ? 'payees' : 'categories';
  const ids =
    by !== 'payee'
      ? row.isGroup
        ? (choices.members[row.key] ?? [])
        : [row.key]
      : row.key === ''
        ? [NO_PAYEE]
        : [
            ...choices.payees.filter((p) => p.name === row.key && p.id !== NO_PAYEE).map((p) => p.id),
            ...choices.accounts.filter((a) => `Transfer : ${a.name}` === row.key).map((a) => `${TRANSFER}${a.id}`),
          ];
  return { list, ids };
}

/** The filter with a spending report's row left out as well. */
export function excludeRow(f: ReportFilter, row: Row, by: By, choices: ReportChoices): ReportFilter {
  const { list, ids } = rowIds(row, by, choices);
  return leavingOut(f, list, [...new Set([...(f.without?.[list] ?? []), ...ids])]);
}

/** The filter with an excluded row counted again, and every other left as it is. */
export function includeRow(f: ReportFilter, row: Row, by: By, choices: ReportChoices): ReportFilter {
  const { list, ids } = rowIds(row, by, choices);
  return leavingOut(
    f,
    list,
    (f.without?.[list] ?? []).filter((id) => !ids.includes(id)),
  );
}

/** Whether a row is excluded, rather than empty for another reason: nothing of it is shown, and some of it was left out. */
export function isRowExcluded(f: ReportFilter, row: Row, by: By, choices: ReportChoices): boolean {
  const { list, ids } = rowIds(row, by, choices);
  return ids.some((id) => f.without?.[list]?.includes(id)) && !ids.some((id) => shows(f, list, id));
}

/** The filter with every excluded category and payee counted again. */
export const includeAll = (f: ReportFilter): ReportFilter => leavingOut(leavingOut(f, 'categories', []), 'payees', []);

/** What a list leaves out, by name: a group whose every category is left out by its own name. `within` keeps one group's. */
function leftOut(f: ReportFilter, list: FilterList, choices: ReportChoices, within: string | null = null): string[] {
  const out = f.without?.[list] ?? [];
  if (list === 'payees') return out.map((id) => payeeName(choices, id));
  if (list === 'accounts') return choices.accounts.filter((a) => out.includes(a.id)).map((a) => a.name);
  const names = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
  const groups = new Map(choices.groups.map((g) => [g.id, g.name]));
  return Object.entries(choices.members)
    .filter(([group]) => within === null || group === within)
    .flatMap(([group, ids]) => {
      const mine = ids.filter((id) => out.includes(id));
      // Hidden Categories is one row of the report, so one name too.
      const whole = mine.length === ids.length && (mine.length > 1 || (group === HIDDEN_MASTER && mine.length === 1));
      return whole ? [groups.get(group) ?? ''] : mine.map((id) => names.get(id) ?? '');
    });
}

/** What a list filter says: "All categories", "All but Rent", "All but 3 categories", "Groceries" or "4 categories". */
export function listLabel(
  f: ReportFilter,
  list: FilterList,
  choices: ReportChoices,
  items: { id: string; name: string }[],
  words: { all: string; one: string; many: string },
): string {
  const count = (n: number) => `${n} ${n === 1 ? words.one : words.many}`;
  // Only what this list offers: an account left out of Net Worth may be none of a spending report's.
  const listed = items.filter((i) => f.without?.[list]?.includes(i.id));
  if (!f[list]) {
    if (!listed.length) return words.all;
    const names = list === 'categories' ? leftOut(f, list, choices) : listed.map((i) => i.name);
    return `All but ${names.length === 1 ? names[0] : count(listed.length)}`;
  }
  const shown = f[list].filter((id) => shows(f, list, id));
  return shown.length === 1 ? (items.find((i) => i.id === shown[0])?.name ?? count(1)) : count(shown.length);
}

/** What a spending report's total leaves out, as the line under it says. */
export interface Excluded {
  /** "Rent", "Rent and Loans", "Rent and 2 more". */
  names: string;
  count: number;
  amount: number;
}

/**
 * What the filter excludes from a spending report: `report` is the report with it, `whole` reads the one without.
 * `within` is the group opened, whose own total is shown. Null when nothing is excluded from what is shown.
 */
export function excludedFrom(
  f: ReportFilter,
  choices: ReportChoices,
  report: Report,
  whole: (f: ReportFilter) => Report | null,
  round: (n: number) => number,
  within: string | null = null,
): Excluded | null {
  const names = [...leftOut(f, 'categories', choices, within), ...leftOut(f, 'payees', choices)];
  if (!names.length) return null;
  const all = whole(includeAll(f));
  if (!all) return null;
  const total = (r: Report) =>
    r.rows.find((x) => (within === null ? x.kind === 'total' : x.key === within))?.total ?? 0;
  return {
    names:
      names.length === 1
        ? names[0]
        : names.length === 2
          ? `${names[0]} and ${names[1]}`
          : `${names[0]} and ${names.length - 1} more`,
    count: names.length,
    amount: round(total(all) - total(report)),
  };
}
