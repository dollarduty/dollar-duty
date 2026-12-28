// YNAB 4's register search, as desktop parses and applies it:
// comma-separated terms, each `key: value` or plain text, all of which a transaction must match. Terms of
// one kind (account, category, payee, flag) are joined into one, any of whose values matches.
//
// A split is matched line by line. Each term marks the lines (and the transaction) it looked at as matching or not, a
// mark once false staying false; a split whose every term
// matched is shown when it, or any line, is still marked, and only those lines count towards the total.
import { desktopDateFormat } from '../../core/desktop-locales';
import { DEFERRED_INCOME, flagOf, HIDDEN_MASTER, IMMEDIATE_INCOME, isTransferPayee, SPLIT } from '../../core/schema';
import type { Entity, Entries } from '../../sync';
import type { Rules } from '../../core/math';
import { type FlagNames, flagsCalled } from '../../core/flag-names';
import type { LinePayees } from './line-payees';

/** Desktop's ErrorLevel, by rank: what a row's icon says. */
type Level = 'none' | 'needsCategory' | 'forReview' | 'error';
const RANK: Record<Level, number> = { none: 0, needsCategory: 1, forReview: 5, error: 10 };
const higher = (a: Level, b: Level) => (RANK[b] > RANK[a] ? b : a);

interface Matchable {
  id: string;
  amount: number;
  memo: string | null;
  /** The category's displayName, "Master: Name"; null when it has none. */
  category: string | null;
  /** Income for this month or for next month. */
  income: 'this' | 'next' | null;
  level: Level;
  expense: boolean;
  incomeOrExpense: boolean;
}

interface Line extends Matchable {
  /** targetAccountText: the transfer payee, for a transfer line; else null. */
  transfer: string | null;
}

/** A transaction as desktop's search sees it. */
export interface Searchable extends Matchable {
  accountId: string;
  date: string;
  /** The payee's name, or "Transfer : Account" for a transfer. */
  payee: string | null;
  check: string | null;
  cleared: 'Cleared' | 'Uncleared' | 'Reconciled';
  flag: string | null;
  needsAcceptance: boolean;
  lines: Line[] | null;
}

export interface SearchContext {
  accounts: ReadonlyMap<string, { name: string; onBudget: boolean; hidden: boolean }>;
  /** Every category's fullName and every payee's name, which a `category:` or `payee:` value equal to matches exactly. */
  categoryNames: string[];
  payeeNames: string[];
  /** The budget's date order and separator, which `on:`, `after:` and `before:` are read in. */
  dateOrder: 'MDY' | 'DMY' | 'YMD';
  dateSeparator: string;
  /** The currency writes a decimal comma: "12,50" between digits is read as 12.50. */
  decimalComma: boolean;
  /** What the person calls each flag, which `flag:` finds as well as its colour. */
  flagNames: FlagNames;
  /** The payees split lines have of their own, which stand for the transaction's on those lines. */
  linePayees: LinePayees;
  /** yyyy-mm-dd: the year a date without one falls in. */
  today: string;
}

/** What Dollar Duty keeps beside a budget that a search reads (this device's record of it has them all). */
export interface KeptForSearch {
  rules?: Rules;
  /** The number formats and the flags' names, as their files hold them. */
  formats?: Entries;
  flags?: Entries;
  /** The payees split lines have of their own. */
  lines?: Entries;
}

/** The context for a budget's entities, its date locale, whether its numbers have a decimal comma, and today. */
export function searchContext(
  live: Iterable<Entity>,
  dateLocale: string,
  decimalComma: boolean,
  today: string,
  flagNames: FlagNames = {},
  linePayees: LinePayees = {},
): SearchContext {
  const accounts = new Map<string, { name: string; onBudget: boolean; hidden: boolean }>();
  const masters = new Map<string, string>();
  const categories: Entity[] = [];
  const payeeNames: string[] = [];
  for (const e of live) {
    if (e.isTombstone) continue;
    if (e.entityType === 'account')
      accounts.set(e.entityId, {
        name: String(e.accountName ?? ''),
        onBudget: e.onBudget !== false,
        hidden: e.hidden === true,
      });
    else if (e.entityType === 'masterCategory') masters.set(e.entityId, String(e.name ?? ''));
    else if (e.entityType === 'category') categories.push(e);
    else if (e.entityType === 'payee' && typeof e.name === 'string') payeeNames.push(e.name);
  }
  const categoryNames = categories.map(
    (c) => `${masters.get(String(c.masterCategoryId)) ?? ''}: ${String(c.name ?? '')}`,
  );
  const dates = desktopDateFormat(dateLocale);
  const separator = dates.replace(/[A-Z]/g, '')[0];
  return {
    accounts,
    categoryNames: [...categoryNames, 'Income: Available this month', 'Income: Available next month'],
    payeeNames,
    dateOrder: dates
      .split(separator)
      .map((p) => p[0])
      .join('') as SearchContext['dateOrder'],
    dateSeparator: separator,
    decimalComma,
    today,
    flagNames,
    linePayees,
  };
}

/** A date as the budget writes it for a search: "10/26/2026" in the US. */
export function searchDate(iso: string, ctx: SearchContext): string {
  const [y, m, d] = iso.split('-');
  const by = { Y: y, M: m, D: d };
  return [...ctx.dateOrder].map((p) => by[p as 'Y' | 'M' | 'D']).join(ctx.dateSeparator);
}

/** A category's displayName, as a search names it: "Master: Name", a hidden one under its old master; null for none. */
export function categoryDisplayName(byId: ReadonlyMap<string, Entity>, id: unknown): string | null {
  if (!id) return null;
  if (id === IMMEDIATE_INCOME) return 'Income: Available this month';
  if (id === DEFERRED_INCOME) return 'Income: Available next month';
  if (id === SPLIT) return '__Internal__: Split (Multiple Categories)...';
  const c = byId.get(String(id));
  if (c?.entityType !== 'category') return null;
  const name = String(c.name ?? '');
  if (c.masterCategoryId === HIDDEN_MASTER) {
    // "OldMaster ` Name ` OldMasterId" shows as "OldMaster: Name" (getFullCategoryNameForMangledHiddenName).
    const p = name.split('`');
    return p.length >= 2 ? `${p[0].trim()}: ${p[1].trim()}` : name;
  }
  return `${String(byId.get(String(c.masterCategoryId))?.name ?? '')}: ${name}`;
}

/** The budget's transactions as the search sees them, splits with their lines. */
export function searchables(live: Iterable<Entity>): Searchable[] {
  const byId = new Map<string, Entity>();
  const transactions: Entity[] = [];
  for (const e of live) {
    if (e.isTombstone) continue;
    byId.set(e.entityId, e);
    if (e.entityType !== 'transaction' || typeof e.date !== 'string') continue;
    transactions.push(e);
    for (const s of (e.subTransactions as Entity[] | undefined) ?? []) if (!s.isTombstone) byId.set(s.entityId, s);
  }
  const accountOf = (id: unknown) => byId.get(String(id));
  const onBudget = (id: unknown) => accountOf(id)?.onBudget !== false;
  const target = (e: Entity): string | null =>
    isTransferPayee(e.payeeId) ? String(e.payeeId).slice('Payee/Transfer:'.length) : null;
  const transferText = (accountId: string | null) =>
    accountId ? `Transfer : ${String(accountOf(accountId)?.accountName ?? '')}` : null;
  const categoryName = (id: unknown) => categoryDisplayName(byId, id);

  // What is missing from it, if anything, and the kind of move it is, which the expense and income terms look for.
  const matchable = (e: Entity, accountId: string, amount: number): Matchable => {
    const to = target(e) ?? ((e.targetAccountId as string | null | undefined) || null);
    const other = e.transferTransactionId ? byId.get(String(e.transferTransactionId)) : undefined;
    const category = e.categoryId || null;
    let level: Level = 'none';
    if (onBudget(accountId)) {
      if (!category) {
        if (amount !== 0 && (!to || !onBudget(to))) level = 'needsCategory';
      } else if (to && onBudget(to) && other && !other.categoryId) level = 'error';
    }
    const existingTransfer = Boolean(to && other);
    const moves = !existingTransfer || onBudget(accountId) !== onBudget(to);
    const inflow = category === IMMEDIATE_INCOME || category === DEFERRED_INCOME;
    return {
      id: e.entityId,
      amount,
      memo: typeof e.memo === 'string' ? e.memo : null,
      category: categoryName(category),
      income: category === IMMEDIATE_INCOME ? 'this' : category === DEFERRED_INCOME ? 'next' : null,
      level,
      expense: moves && !inflow,
      incomeOrExpense: moves,
    };
  };

  return transactions.map((t) => {
    const accountId = String(t.accountId);
    const split = t.categoryId === SPLIT;
    const lines = split
      ? ((t.subTransactions as Entity[] | undefined) ?? [])
          .filter((s) => !s.isTombstone)
          .map((s): Line => {
            const to = target(s) ?? ((s.targetAccountId as string | null | undefined) || null);
            return { ...matchable(s, accountId, Number(s.amount ?? 0)), transfer: transferText(to) };
          })
      : null;
    const base = matchable(t, accountId, Number(t.amount ?? 0));
    // MatchableTransaction: a split takes its lines' worst; one not accepted, from the scheduler or an import, is for review.
    let level = lines ? lines.reduce((l, s) => higher(l, s.level), base.level) : base.level;
    const imported = t.source != null && t.source !== 'UserEntered';
    const scheduled = t.dateEnteredFromSchedule != null;
    if (t.accepted === false && RANK[level] <= RANK.forReview && (scheduled || imported)) level = 'forReview';
    const payee =
      transferText(target(t)) ?? (t.payeeId ? String(byId.get(String(t.payeeId))?.name ?? '') || null : null);
    return {
      ...base,
      level,
      accountId,
      date: String(t.date),
      payee,
      check: typeof t.checkNumber === 'string' ? t.checkNumber : null,
      cleared: t.cleared === 'Cleared' || t.cleared === 'Reconciled' ? t.cleared : 'Uncleared',
      flag: flagOf(t.flag),
      needsAcceptance: t.accepted === false && (scheduled || imported),
      lines,
    };
  });
}

// ---- Parsing --------------------------------------------------------------------------------------------------------

/** What one term says of a transaction: whether it matches, and the marks it leaves on it and its lines. */
interface Verdict {
  match: boolean;
  /** Per id: true or false where the term looked; absent where it didn't. */
  marks: [string, boolean][];
}
type Term = (t: Searchable) => Verdict;

const ids = (t: Searchable) => [t.id, ...(t.lines ?? []).map((l) => l.id)];
/** A term about the whole transaction: it marks it and every line alike. */
const whole =
  (test: (t: Searchable) => boolean): Term =>
  (t) => {
    const match = test(t);
    return { match, marks: ids(t).map((id) => [id, match]) };
  };
/** A term about each line and the transaction itself: any of them matching matches. */
const each =
  (line: (l: Line, t: Searchable) => boolean, own: (t: Searchable) => boolean): Term =>
  (t) => {
    const marks: [string, boolean][] = (t.lines ?? []).map((l) => [l.id, line(l, t)]);
    marks.push([t.id, own(t)]);
    return { match: marks.some(([, m]) => m), marks };
  };

const lower = (s: string) => s.toLocaleLowerCase();
const contains = (hay: string | null, needle: string) => hay != null && lower(hay).includes(lower(needle));
/** Anything Number() reads, "" included. */
const isNumeric = (s: string) => !Number.isNaN(Number(s));

/** A typed date read in the budget's date order: "10/26/2026", "10/26" (this year), "102626", "20261026". */
export function parseSearchDate(
  text: string,
  ctx: Pick<SearchContext, 'dateOrder' | 'dateSeparator' | 'today'>,
  allowOutOfRange = true,
): string | null {
  if (!text) return null;
  let s = text;
  for (const d of ['.', '-', "'", ctx.dateSeparator]) s = s.split(d).join('/');
  let p1: string;
  let p2: string;
  let p3: string;
  if (!s.includes('/')) {
    if (!isNumeric(s)) return null;
    if (s.length === 6) [p1, p2, p3] = [s.substr(0, 2), s.substr(2, 2), s.substr(4, 2)];
    else if (s.length !== 8) return null;
    else if (ctx.dateOrder === 'YMD') [p1, p2, p3] = [s.substr(0, 4), s.substr(4, 2), s.substr(6, 2)];
    else [p1, p2, p3] = [s.substr(0, 2), s.substr(2, 2), s.substr(4, 4)];
  } else {
    const split = s.split('/');
    if (split.length < 2) return null;
    p1 = split[0].trim();
    p2 = split[1].trim();
    p3 = (split[2] ?? '').trim();
    // As desktop: a time after the year is cut off, and the year's last digit with it.
    const i = p3.indexOf(' ');
    if (i > 0) p3 = p3.substring(0, i - 1);
  }
  const [y, m, d] = ctx.dateOrder === 'MDY' ? [p3, p1, p2] : ctx.dateOrder === 'DMY' ? [p3, p2, p1] : [p1, p2, p3];
  if (!isNumeric(d) || !isNumeric(m) || !isNumeric(y)) return null;
  const day = d === '' ? 1 : Number.parseInt(d, 10);
  const month = m === '' ? 0 : Number.parseInt(m, 10) - 1;
  let year = y === '' ? Number(ctx.today.slice(0, 4)) : Number.parseInt(y, 10);
  if (year < 100) year += year > 70 ? 1900 : 2000;
  if (!allowOutOfRange && (month < 0 || month > 11 || day < 0 || day > 31 || year < 1000 || year > 3000)) return null;
  if (![day, month, year].every(Number.isFinite)) return null;
  // The Date rolls a day or month past its end over, as desktop's does.
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year, month, day);
  return date.toISOString().slice(0, 10);
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "October", "Oct 2026" or "10 2026", to the first of that month. */
export function parseIncomeMonth(text: string, today: string): string | null {
  const parts = text.split(' ');
  if (parts.length > 2) return null;
  let month = MONTHS.indexOf(parts[0]);
  if (month < 0) month = MONTHS.map((n) => n.slice(0, 3)).indexOf(parts[0]);
  if (month >= 0) month++;
  else if (isNumeric(parts[0])) month = Math.trunc(Number(parts[0]));
  if (month < 1 || month > 12) return null;
  const year = parts.length === 1 ? Number(today.slice(0, 4)) : Math.trunc(Number(parts[1])) || 0;
  return parseSearchDate(`01.${month}.${year}`, { dateOrder: 'DMY', dateSeparator: '/', today }, false);
}

const monthOf = (iso: string) => iso.slice(0, 7);
const previousMonth = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** A plain-text term (AdaptiveSearchItem): payee, category, memo or check number contains it, or it is the outflow or inflow. */
function adaptive(text: string, field: 'memo' | null, linePayees: LinePayees = {}): Term {
  const numeric = isNumeric(text);
  const value = Number(text);
  const has = (s: string | null) => (s ? (text ? contains(s, text) : false) : !text);
  const amount = (m: Matchable) =>
    numeric && ((m.amount < 0 ? -m.amount : 0) === value || (m.amount > 0 ? m.amount : 0) === value);
  if (field === 'memo')
    return each(
      (l) => has(l.memo),
      (t) => has(t.memo),
    );
  return each(
    (l) =>
      has(l.transfer) ||
      (l.id in linePayees && has(linePayees[l.id].name)) ||
      has(l.category) ||
      has(l.memo) ||
      amount(l),
    (t) => has(t.payee) || has(t.category) || has(t.memo) || has(t.check) || amount(t),
  );
}

/** AmountSearchItem: `outflow: 12`, `outflow: >12`, `inflow: <12`. */
function amountTerm(kind: 'outflow' | 'inflow', text: string): Term {
  const op = text.startsWith('>') ? '>' : text.startsWith('<') ? '<' : '=';
  const value = Number(op === '=' ? text : text.slice(1));
  const test = (m: Matchable) => {
    if (Number.isNaN(value)) return false;
    const target = kind === 'outflow' ? -value : value;
    if (op === '=') return m.amount === target;
    // More outflow is a lower amount.
    return (op === '>') === (kind === 'inflow') ? m.amount >= target : m.amount <= target;
  };
  return each(test, test);
}

/** `category:` or `payee:` values: equal to a known name matches exactly, else as part of one; none at all matches the empty. */
function namesTerm(given: string[], known: string[], kind: 'category' | 'payee', linePayees: LinePayees = {}): Term {
  // An empty value is no value (addSearchString).
  const values = given.filter(Boolean);
  const exact = values.filter((v) => known.some((k) => lower(k) === lower(v)));
  const partial = values.filter((v) => !exact.includes(v));
  const matches = (name: string | null) =>
    values.length
      ? name != null &&
        name !== '' &&
        (exact.some((v) => lower(v) === lower(name)) || partial.some((v) => contains(name, v)))
      : !name;
  if (kind === 'category')
    return each(
      (l) => matches(l.category),
      (t) => matches(t.category),
    );
  // A line's payee is its transfer's or its own, else the transaction's.
  return each(
    (l, t) => matches(l.transfer || linePayees[l.id]?.name || t.payee),
    (t) => matches(t.payee),
  );
}

function accountsTerm(values: string[], ctx: SearchContext): Term {
  const groups = { budget: false, offBudget: false, closedBudget: false, closedOffBudget: false };
  const names: string[] = [];
  for (const v of values) {
    if (v === 'Budget Accounts') groups.budget = true;
    else if (v === 'Off-Budget Accounts') groups.offBudget = true;
    else if (v === 'Closed Accounts') groups.closedBudget = groups.closedOffBudget = true;
    else if (v === 'Closed Budget Accounts') groups.closedBudget = true;
    else if (v === 'Closed Off-Budget Accounts') groups.closedOffBudget = true;
    else if (v) names.push(v);
  }
  const any = names.length > 0 || Object.values(groups).some(Boolean);
  // With nothing to look for it matches nothing, and marks nothing.
  if (!any) return () => ({ match: false, marks: [] });
  return whole((t) => {
    const a = ctx.accounts.get(t.accountId);
    if (!a) return false;
    if (
      a.onBudget && !a.hidden
        ? groups.budget
        : !a.onBudget && !a.hidden
          ? groups.offBudget
          : a.onBudget
            ? groups.closedBudget
            : groups.closedOffBudget
    )
      return true;
    return names.some((n) => contains(a.name, n));
  });
}

/** IncomeForSearchItem: the income a month is given, this month's and last month's for next. It only marks what matches. */
function incomeTerm(text: string, today: string): Term {
  const month = parseIncomeMonth(text, today);
  const test = (m: Matchable, date: string) => {
    if (!month || !m.income) return false;
    if (monthOf(date) > monthOf(month)) return false;
    if (monthOf(date) === monthOf(month)) return m.income === 'this';
    return previousMonth(month) === monthOf(date) && m.income === 'next';
  };
  return (t) => {
    if (!month) return { match: false, marks: [] };
    const hits = t.lines ? t.lines.filter((l) => test(l, t.date)) : test(t, t.date) ? [t] : [];
    return { match: hits.length > 0, marks: hits.map((h) => [h.id, true]) };
  };
}

function isTerm(value: string): Term | null {
  switch (value.toLowerCase()) {
    case 'approved':
      return whole((t) => !t.needsAcceptance);
    case 'unapproved':
      return whole((t) => t.needsAcceptance);
    case 'error':
      return each(
        (l) => l.level === 'error',
        (t) => t.level === 'error',
      );
    case 'reminder':
      return whole((t) => t.level === 'forReview');
    case 'needscategory':
      return each(
        (l) => l.level === 'needsCategory',
        (t) => t.level === 'needsCategory',
      );
    case 'cleared or reconciled':
      return whole((t) => t.cleared !== 'Uncleared');
    case 'unreconciled':
      return whole((t) => t.cleared !== 'Reconciled');
    case 'expense':
      return each(
        (l) => l.expense,
        (t) => t.expense,
      );
    case 'income or expense':
      return each(
        (l) => l.incomeOrExpense,
        (t) => t.incomeOrExpense,
      );
  }
  const cleared = ['Cleared', 'Uncleared', 'Reconciled'].find((c) => c.toLowerCase() === value.toLowerCase());
  return cleared ? whole((t) => t.cleared === cleared) : null;
}

/** The terms of a search, or none for an empty one. */
export function parseSearch(text: string, ctx: SearchContext): Term[] {
  // A decimal comma between digits is a point; commas elsewhere part the terms.
  const prepared = ctx.decimalComma
    ? text.replace(/(?<=\d)\.(?=\d{3}(?!\d))/g, '').replace(/(?<=\d),(?=\d)/g, '.')
    : text;
  const terms: Term[] = [];
  const grouped = {
    account: [] as string[],
    category: [] as string[],
    payee: [] as string[],
    flag: [] as (string | null)[],
  };
  const order: (keyof typeof grouped)[] = [];
  const group = <K extends keyof typeof grouped>(kind: K, value: (typeof grouped)[K][number]) => {
    if (!order.includes(kind)) {
      order.push(kind);
      terms.push((t) => kinds[kind](t));
    }
    (grouped[kind] as unknown[]).push(value);
  };
  for (const raw of prepared.split(',')) {
    const term = raw.trim();
    if (!term) continue;
    const colon = term.indexOf(':');
    const key = colon < 0 ? '' : term.slice(0, colon).trim().toLowerCase();
    const value = (colon < 0 ? term : term.slice(colon + 1)).trim();
    switch (key) {
      case 'account':
        group('account', value);
        break;
      case 'flag': {
        if (value.toLowerCase() === 'none') group('flag', null);
        else for (const flag of flagsCalled(value, ctx.flagNames)) group('flag', flag);
        break;
      }
      case 'is': {
        const t = isTerm(value);
        if (t) terms.push(t);
        break;
      }
      case 'category':
        group('category', value);
        break;
      case 'payee':
        group('payee', value);
        break;
      case 'memo':
        terms.push(adaptive(value, 'memo'));
        break;
      case 'check':
        // CheckSearchItem: a number containing it, or none when it is empty.
        terms.push(whole((t) => (t.check ? t.check.includes(value) : !value)));
        break;
      case 'on':
      case 'after':
      case 'before': {
        const date = parseSearchDate(value, ctx);
        terms.push(
          date
            ? whole((t) => (key === 'on' ? t.date === date : key === 'after' ? t.date >= date : t.date <= date))
            : () => ({ match: false, marks: [] }),
        );
        break;
      }
      case 'outflow':
      case 'inflow':
        terms.push(amountTerm(key, value));
        break;
      case 'income':
        terms.push(incomeTerm(value, ctx.today));
        break;
      default:
        terms.push(adaptive(value, null, ctx.linePayees));
    }
  }
  // The grouped kinds read their values as they stand once every term is parsed.
  const kinds: Record<keyof typeof grouped, Term> = {
    account: (t) => accountsTerm(grouped.account, ctx)(t),
    category: (t) => namesTerm(grouped.category, ctx.categoryNames, 'category')(t),
    payee: (t) => namesTerm(grouped.payee, ctx.payeeNames, 'payee', ctx.linePayees)(t),
    flag: whole((t) => grouped.flag.includes(t.flag)),
  };
  return terms;
}

export interface Found {
  /** The ids of the transactions shown, and for each the amount it adds to the total. */
  amounts: Map<string, number>;
  total: number;
}

/** The transactions a search shows, and their total: a split's by its matching lines alone. */
export function runSearch(terms: Term[], items: Iterable<Searchable>): Found {
  const amounts = new Map<string, number>();
  let total = 0;
  for (const t of items) {
    // No terms is no filter (getFunctionWrapperForSearchItems).
    if (!terms.length) {
      amounts.set(t.id, t.amount);
      total += t.amount;
      continue;
    }
    const marks = new Map<string, boolean>();
    let shown = true;
    for (const term of terms) {
      const v = term(t);
      for (const [id, m] of v.marks) marks.set(id, marks.has(id) ? (marks.get(id) as boolean) && m : m);
      if (!v.match) {
        shown = false;
        break;
      }
    }
    if (!shown) continue;
    if (t.lines) {
      if (marks.get(t.id) !== true && t.lines.every((l) => marks.get(l.id) === true)) marks.set(t.id, true);
      if (marks.get(t.id) !== true && !t.lines.some((l) => marks.get(l.id) === true)) continue;
    }
    const amount = t.lines ? t.lines.reduce((n, l) => n + (marks.get(l.id) === true ? l.amount : 0), 0) : t.amount;
    amounts.set(t.id, amount);
    total += amount;
  }
  return { amounts, total };
}
