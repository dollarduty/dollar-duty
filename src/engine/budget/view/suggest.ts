// Desktop's register search drop-down: as the person types a search, the filters that fit
// the term being typed, the text after the last comma. Picking one puts its search text in place of that term with a
// comma after it (SparkAutoComplete.selectCurrentDropDownItem), so the next term can follow. The items and their
// order are desktop's: the dates, the accounts (all-accounts register only), Income:, the amounts, the flags, approval,
// cleared, every payee, every category, then the plain-text finds. Read-only.
import { currencyOf } from '../../core/currency';
import { flagLabel, liveFlagNames } from '../../core/flag-names';
import { chosenLook } from '../../core/number-look';
import { DEFERRED_INCOME, FLAGS, HIDDEN_MASTER, IMMEDIATE_INCOME, SPLIT } from '../../core/schema';
import type { Entity } from '../../sync';
import { type Log, fold } from '../changes';
import {
  categoryDisplayName,
  type KeptForSearch,
  parseIncomeMonth,
  parseSearchDate,
  type SearchContext,
  searchContext,
  searchDate,
} from './search';

/** One row of the drop-down. */
export interface SearchSuggestion {
  /** The grey prefix desktop shows before the description ("Payee: "). */
  prefix: string;
  description: string;
  /** What picking it puts in the search; null for a row that only explains (Dates' "Enter dates as …"). */
  text: string | null;
  /** A group's row (an account kind, a master category), which desktop shows in bold. Pickable all the same. */
  heading?: true;
}

/** Desktop's BLANK_SEARCH_STRING: the payee or category row that finds transactions with none. */
export const BLANK = '(Blank)';

const lower = (s: string) => s.toLocaleLowerCase();
const contains = (hay: string, needle: string) => lower(hay).includes(lower(needle));

/** One kind of drop-down item: its rows for the term being typed. */
type Item = (term: string) => SearchSuggestion | null;

/** The prefix begun ("pay", "payee: sh"), or the prefix and description containing the term. */
function plainMatch(prefix: string, description: string, term: string): boolean {
  if (!term) return false;
  const parts = term.split(':');
  const before = parts[0].trim();
  if (before && lower(prefix).startsWith(lower(before))) {
    if (parts.length === 1 || !parts[1]) return true;
    if (parts.length === 2 && contains(description, parts[1].trim())) return true;
  }
  return contains(prefix + description, term);
}

/** A row of a fixed list: a flag, a cleared state, a payee, an account. */
const plain =
  (prefix: string, description: string, text: string, heading?: true): Item =>
  (term) =>
    plainMatch(prefix, description, term) ? { prefix, description, text, ...(heading && { heading }) } : null;

/** The value after a prefix the term begins ("outflow: 12" → "12"), the whole term without one, or null for "outflow:" alone. */
function afterPrefix(prefix: string, term: string): { value: string | null } | undefined {
  const parts = term.split(':');
  const before = parts[0].trim();
  if (before && lower(prefix).startsWith(lower(before))) {
    if (parts.length === 1 || !parts[1]) return { value: null };
    if (parts.length !== 2) return undefined;
    return { value: parts[1].trim() };
  }
  return { value: term };
}

/** DateFilterItem: On:, Before: and After: a date the term is or ends with, and Dates' hint while it is none. */
function dateItems(ctx: SearchContext): Item[] {
  const pattern = ctx.dateOrder
    .split('')
    .map((p) => (p === 'Y' ? 'YYYY' : `${p}${p}`))
    .join(ctx.dateSeparator);
  const hint: Item = (term) =>
    !term.includes('on:') && !term.includes('after:') && !term.includes('before:') && !parseSearchDate(term, ctx, false)
      ? { prefix: 'Dates', description: `(Enter dates as ${pattern})`, text: null }
      : null;
  const typed =
    (prefix: string, words: string): Item =>
    (term) => {
      const v = afterPrefix(prefix, term);
      if (!v) return null;
      if (v.value === null) return { prefix, description: `${words} ${pattern}`, text: null };
      const date = parseSearchDate(v.value, ctx, false);
      return date ? { prefix, description: `${words} ${searchDate(date, ctx)}`, text: prefix + v.value } : null;
    };
  return [hint, typed('On:', 'On'), typed('Before:', 'On or before'), typed('After:', 'On or after')];
}

/** AmountFilterItem: an outflow or inflow equal to, at least or at most a number. */
function amountItems(format: (n: number) => string, zero: string): Item[] {
  const kinds = [
    ['Outflow:', 'Outflow', '='],
    ['Outflow:', 'Outflow', '>'],
    ['Outflow:', 'Outflow', '<'],
    ['Inflow:', 'Inflow', '='],
    ['Inflow:', 'Inflow', '>'],
    ['Inflow:', 'Inflow', '<'],
  ] as const;
  const words = { '=': 'equals', '>': 'more or equal to', '<': 'less or equal to' };
  return kinds.map(
    ([prefix, name, op]): Item =>
      (term) => {
        if (!term) return null;
        const v = afterPrefix(prefix, term);
        if (!v) return null;
        const description = (amount: string) => `${name} ${words[op]} ${amount}`;
        if (v.value === null)
          return { prefix, description: description(zero), text: `${prefix}${op === '=' ? '' : ` ${op}`}0` };
        let value = v.value;
        if (value.startsWith('>') || value.startsWith('<')) {
          if (value[0] !== op) return null;
          value = value.slice(1);
        }
        const n = Number(value);
        if (Number.isNaN(n)) return null;
        return { prefix, description: description(format(n)), text: `${prefix}${op === '=' ? '' : ` ${op}`}${value}` };
      },
  );
}

/** IncomeForFilterItem: income for a month, "Income: October 2026". */
function incomeItem(today: string, monthName: (iso: string) => string): Item {
  const prefix = 'Income:';
  return (term) => {
    if (!term) return null;
    const v = afterPrefix(prefix, term);
    if (!v) return null;
    if (v.value === null)
      return { prefix, description: `(Enter month like 'Income: ${monthName(today)}')`, text: null };
    const month = parseIncomeMonth(v.value, today);
    return month
      ? { prefix, description: `(Enter month like 'Income: ${monthName(month)}')`, text: prefix + v.value }
      : null;
  };
}

/** CategoryFilterItem: also matched as "Master: Sub", and a master category by any of its categories' names. */
function categoryItem(master: string | null, name: string, description: string, text: string, subs: string[]): Item {
  const prefix = 'Category: ';
  const row: SearchSuggestion =
    master === null ? { prefix, description, text, heading: true } : { prefix, description, text };
  return (term) => {
    if (plainMatch(prefix, description, term)) return row;
    if (!term) return null;
    const parts = term.split(':');
    let masterName: string | null = null;
    let subName: string | null = null;
    let masterName2: string | null = null;
    if (parts.length === 2) [masterName, subName, masterName2] = [parts[0], parts[1], parts[1]];
    else if (parts.length === 3) [masterName, subName] = [parts[1], parts[2]];
    if (masterName) {
      if (master === null) {
        if (contains(name, masterName) || (masterName2 && contains(name, masterName2))) return row;
      } else if (contains(master, masterName)) {
        if (!subName || contains(name, subName)) return row;
      } else if (masterName2 && contains(master, masterName2)) return row;
    } else if (master === null && subs.some((s) => contains(s, term))) return row;
    return null;
  };
}

/** AdaptiveFilterItem and ErrorLevelFilterItem: find the term in any field, the payee, the category, the memo or the check number; or a problem. */
function adaptiveItems(): Item[] {
  const finds = [
    ['', 'in any field'],
    ['Payee: ', 'in the payee'],
    ['Category: ', 'in the category'],
    ['Memo: ', 'in the memo'],
    ['Check:', 'in the check number'],
  ] as const;
  return [
    ...finds.map(
      ([prefix, where]): Item =>
        (term) =>
          term ? { prefix, description: `Find "${term}" ${where}`, text: prefix + term } : null,
    ),
    ...['Error', 'NeedsCategory', 'Reminder'].map((level) => plain('Is:', level, `Is:${level}`)),
  ];
}

/**
 * The drop-down's rows for `text` as typed in the search of `register` (an account's id, or 'all'): matched against
 * the term after its last comma, none while that is empty.
 */
export function searchSuggestions(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  register: string,
  text: string,
  today: string,
  { formats, flags }: KeptForSearch = {},
): SearchSuggestion[] {
  const term = text.slice(text.lastIndexOf(',') + 1).trim();
  if (!term) return [];
  const flagNames = liveFlagNames(flags);
  const live = [...fold(synced, log).entities.values()].filter((e) => !e.isTombstone);
  const meta = live.find((e) => e.entityType === 'budgetMetaData');
  const locale = String(meta?.currencyLocale ?? 'en_US');
  const currency = currencyOf(
    locale,
    (meta?.currencyISOSymbol as string | null | undefined) ?? null,
    String(meta?.dateLocale ?? 'en_US'),
    chosenLook(formats, locale),
  );
  const ctx = searchContext(live, currency.dateLocale, currency.decimal === ',', today, flagNames);
  const byId = new Map(live.map((e) => [e.entityId, e]));
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const monthName = (iso: string) =>
    new Intl.DateTimeFormat(currency.dates, { month: 'long', year: 'numeric' }).format(
      new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, 1),
    );

  // AccountFilterItems: open budget accounts, open off-budget ones, then the closed of each, under their kinds.
  const accounts = live.filter((e) => e.entityType === 'account').sort(byIndex);
  const account = (a: Entity) =>
    plain('Account: ', String(a.accountName ?? ''), `Account: ${String(a.accountName ?? '')}`);
  const kind = (name: string) => plain('Account: ', name, `Account: ${name}`, true);
  const group = (name: string, list: Entity[]) => (list.length ? [kind(name), ...list.map(account)] : []);
  const open = accounts.filter((a) => a.hidden !== true);
  const closedBudget = accounts.filter((a) => a.hidden === true && a.onBudget !== false);
  const closedOff = accounts.filter((a) => a.hidden === true && a.onBudget === false);
  const accountItems = [
    kind('Budget Accounts'),
    ...open.filter((a) => a.onBudget !== false).map(account),
    ...group(
      'Off-Budget Accounts',
      open.filter((a) => a.onBudget === false),
    ),
    ...(closedBudget.length || closedOff.length ? [kind('Closed Accounts')] : []),
    ...group('Closed Budget Accounts', closedBudget),
    ...group('Closed Off-Budget Accounts', closedOff),
  ];

  // PayeeFilterItems: none, then every enabled payee by name, transfers' "Transfer : Account" among them.
  const payees = live
    .filter((e) => e.entityType === 'payee' && e.enabled !== false && typeof e.name === 'string')
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' }));
  const payeeItems = [
    plain('Payee: ', '', 'Payee: '),
    ...payees.map((p) => plain('Payee: ', String(p.name), `Payee: ${String(p.name)}`)),
  ];

  // CategoryFilterItems: none, Split, Income and its two, then each shown master category and its categories.
  const masters = live
    .filter(
      (e) => e.entityType === 'masterCategory' && (e.type ?? 'OUTFLOW') === 'OUTFLOW' && e.entityId !== HIDDEN_MASTER,
    )
    .sort(byIndex);
  const income = ['Available this month', 'Available next month'];
  const categoryItems = [
    plain('Category: ', '', 'Category: '),
    categoryItem(
      '__Internal__',
      'Split (Multiple Categories)...',
      'Split (Multiple Categories)...',
      `Category: ${categoryDisplayName(byId, SPLIT)}`,
      [],
    ),
    categoryItem(null, 'Income', 'Income', 'Category: Income', income),
    ...[IMMEDIATE_INCOME, DEFERRED_INCOME].map((id, i) =>
      categoryItem('Income', income[i], `Income: ${income[i]}`, `Category: ${categoryDisplayName(byId, id)}`, []),
    ),
    ...masters.flatMap((m) => {
      const name = String(m.name ?? '');
      const subs = live.filter((c) => c.entityType === 'category' && c.masterCategoryId === m.entityId).sort(byIndex);
      const subNames = subs.map((c) => String(c.name ?? ''));
      return [
        categoryItem(null, name, name, `Category: ${name}`, subNames),
        ...subNames.map((sub) => categoryItem(name, sub, `${name}: ${sub}`, `Category: ${name}: ${sub}`, [])),
      ];
    }),
  ];

  // A named flag by its name, and found by its colour too. What is picked is the colour, which a later rename leaves true.
  const flagItems = ['None', ...FLAGS].map((f): Item => {
    const [prefix, description] = ['Flag: ', flagLabel(f, flagNames)];
    return (term) =>
      plainMatch(prefix, description, term) || plainMatch(prefix, f, term)
        ? { prefix, description, text: `Flag: ${f}` }
        : null;
  });
  const approvalItems = ['Approved', 'Unapproved'].map((a) => plain('Is: ', a, `Is: ${a}`));
  const clearedItems = ['Cleared', 'Uncleared', 'Reconciled', 'Cleared or Reconciled', 'Unreconciled'].map((c) =>
    plain('Is: ', c, `Is: ${c}`),
  );
  const amounts = amountItems((n) => currency.format(n), currency.plain(0));
  const items =
    register === 'all'
      ? [
          ...dateItems(ctx),
          ...accountItems,
          incomeItem(today, monthName),
          ...amounts,
          ...flagItems,
          ...approvalItems,
          ...clearedItems,
          ...payeeItems,
          ...categoryItems,
          ...adaptiveItems(),
        ]
      : [
          ...dateItems(ctx),
          ...amounts,
          incomeItem(today, monthName),
          ...flagItems,
          ...approvalItems,
          ...clearedItems,
          ...payeeItems,
          ...categoryItems,
          ...adaptiveItems(),
        ];
  return items
    .map((item) => item(term))
    .filter((s): s is SearchSuggestion => s !== null)
    .map((s) => (s.description === '' ? { ...s, description: BLANK } : s));
}

/** The search with `text` picked from the drop-down: in place of the term being typed, and a comma after it. */
export function withSuggestion(search: string, text: string): string {
  const start = search.lastIndexOf(',') + 1;
  return `${search.slice(0, start)}${start > 0 ? ' ' : ''}${text}, `;
}
