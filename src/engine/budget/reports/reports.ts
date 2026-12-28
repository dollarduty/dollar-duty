// Desktop's Reports window (ReportPanel and its data providers): Spending By Category, Spending By Payee, Spending
// Trends, Income v. Expense, Net Worth and Balance Over Time, with the date, account, category and payee filters, and each report's
// Export.... The rows are desktop's HOReportDataRow trees, so the export writes what desktop
// writes. Read-only: nothing here changes the budget.
import { decimalDigits, desktopCurrencySymbol, roundAmount } from '../../core/currency';
import { desktopAmountFormat } from '../../core/desktop-locales';
import { addMonths, computeBudget, type MonthNumbers, type Rules } from '../../core/math';
import {
  DEFERRED_INCOME,
  HIDDEN_MASTER,
  hiddenCategoryParts,
  IMMEDIATE_INCOME,
  isBuiltInMaster,
  isTransferPayee,
  PRE_YNAB_DEBT_MASTER,
  SPLIT,
  STARTING_BALANCE_PAYEE,
  UNCATEGORIZED,
} from '../../core/schema';
import type { Entity, Entries } from '../../sync';
import { linePayeesOf } from '../view';
import { amountWriter, BOM, type ExportFile, quote } from './export';
import { type Log, fold } from '../changes';

export type ReportKind =
  | 'spending-by-category'
  | 'spending-by-payee'
  | 'spending-trends'
  | 'income-expense'
  | 'net-worth'
  | 'balance-over-time';

/** ReportConstants: each report's name, as its tab and its export's file name give it. */
export const REPORT_NAMES: Record<ReportKind, string> = {
  'spending-by-category': 'Spending By Category',
  'spending-by-payee': 'Spending By Payee',
  'spending-trends': 'Spending Trends',
  'income-expense': 'Income v. Expense',
  'net-worth': 'Net Worth',
  'balance-over-time': 'Balance Over Time',
};

/** The payee filter's "[No Payee]" (ReportConstants.NO_PAYEE_OPTION). */
export const NO_PAYEE = '';

/** A report's filters. A list narrows the report to its ids; null is all of them. */
export interface ReportFilter {
  /** The first and last months shown (yyyy-mm). */
  from: string;
  to: string;
  /** The quick choice (DatePreset.label) the months were picked by: two can be the same months. */
  label?: string;
  accounts: string[] | null;
  /** Categories, UNCATEGORIZED for transactions with none. */
  categories: string[] | null;
  /** Payees, NO_PAYEE for transactions with none. */
  payees: string[] | null;
  /** Not desktop's: ids left out whatever the lists above show, so "all but these" stays that as the budget grows. */
  without?: { accounts?: string[]; categories?: string[]; payees?: string[] };
}

export type FilterList = 'accounts' | 'categories' | 'payees';

/** Whether the filter shows `id`. */
export const shows = (f: ReportFilter, list: FilterList, id: string): boolean =>
  (!f[list] || f[list].includes(id)) && !f.without?.[list]?.includes(id);

/** One HOReportDataRow. */
export interface ReportRow {
  label: string;
  /** The export's Master Category for a category's row (getMasterCategoryName); null writes the label instead. */
  master: string | null;
  /** One a month, as the report's months. */
  values: number[];
  average: number;
  total: number;
  kind: 'header' | 'group' | 'line' | 'summary' | 'total';
  /**
   * Not desktop's, and never exported: what the row stands for, so a screen can find the transactions behind it. A
   * category's id (UNCATEGORIZED for Uncategorized), a master category's id ('__Uncategorized__' for its group), or a
   * payee's name ('' for none) in Spending By Payee. Absent on totals and income rows.
   */
  key?: string;
  /** Written as a line of the export of its own (includeRowInExport). Its children are written either way. */
  exported: boolean;
  /** Written with its label alone (excludeRowDataFromExport). */
  labelOnly: boolean;
  children: ReportRow[];
}

export interface Report {
  kind: ReportKind;
  /** The months shown, oldest first (yyyy-mm). */
  months: string[];
  /** The export's columns. */
  columns: string[];
  rows: ReportRow[];
  /** Net Worth's chart: the month-end total of the accounts in credit, and of those in debt (as a positive amount). */
  assets?: number[];
  liabilities?: number[];
  /**
   * Not desktop's: the part of the spending shown that moved money to tracking (off-budget) accounts, by account in the
   * accounts' order, signed as spending. YNAB 4 counts it as spending; this says so. Absent when there is none, and
   * never in the rows, so the export is desktop's. Spending reports and Income v. Expense.
   */
  tracking?: { accountId: string; name: string; total: number }[];
  /**
   * Not desktop's: Income v. Expense's money coming in with no category, which desktop counts under Expenses
   * (Uncategorized). Absent when there is none.
   */
  uncategorizedIn?: number;
  /** Income v. Expense on new YNAB's rules: income below zero (a balance adjustment) nets off income, and is never spending. */
  netsIncome?: true;
}

/** What the reports can be filtered by, and the months they can show. */
export interface ReportChoices {
  /** Every month a report can show (ReportPanel.createMonthNameList), oldest first. */
  months: string[];
  /** The months desktop opens the reports on: this year, within those months. */
  from: string;
  to: string;
  accounts: { id: string; name: string; onBudget: boolean; closed: boolean }[];
  /** Each master category's categories, Uncategorized and the hidden ones included. */
  groups: { id: string; name: string; categories: { id: string; name: string }[] }[];
  payees: { id: string; name: string }[];
  /** Not desktop's: the first month with anything in it (income, money budgeted or spent), or null for none. */
  firstData: string | null;
  /**
   * Not desktop's: each master category the spending reports list (its ReportRow.key) with every one of its categories,
   * as the reports group them on the budget's rules, spent in or not. What a group had budgeted is its categories'.
   */
  members: Record<string, string[]>;
}

const UNCATEGORIZED_NAME = 'Uncategorized Transactions';
const HIDDEN_NAME = 'Hidden Categories';
/** UncategorizedMasterCategory's one category, which has no entity; its row stands for transactions with no category. */
const UNCATEGORIZED_ROW = UNCATEGORIZED;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A month as "MMM 'YY", the export's month columns. */
export function columnName(month: string): string {
  const [y, m] = month.split('-');
  return `${SHORT_MONTHS[Number(m) - 1]} '${y.slice(2)}`;
}

/** A transaction, or a split's line, as a report reads it (BaseTransaction). */
interface Item {
  /** The transaction's id, or a split line's. */
  id: string;
  /** For a split's line, the transaction it is a line of. */
  parentId: string | null;
  date: string;
  memo: string | null;
  month: string;
  accountId: string;
  amount: number;
  /** Its category; null for none. For a split, SPLIT, with its lines in `lines`. */
  category: string | null;
  payeeId: string | null;
  /** The payee as desktop names it: a transfer as "Transfer : Account". */
  payee: string | null;
  /** The account a transfer goes to. */
  target: string | null;
  lines: Item[] | null;
}

/** The budget with this phone's waiting changes in it, and what has been read off it so far, by the rules read for. */
interface Folded {
  waiting: string;
  /** Every entity, and those not deleted. */
  all: Entity[];
  live: Entity[];
  withData?: string[];
  /** By the rules, and what is kept of the lines' payees. */
  reads: Map<string, Read>;
}

/**
 * The last fold of each budget as synced. The Reports tab asks for a dozen reports as it opens, and folding and reading
 * a long budget for each took most of a second on a slow phone. A sync makes a new map, so its entry is a new one; the
 * log is read afresh from storage on every call, so the waiting changes are told apart by their content. A read is
 * shared by every report made from it: nothing below may change it.
 */
const lastFold = new WeakMap<ReadonlyMap<string, Entity>, Folded>();

function foldOnce(synced: ReadonlyMap<string, Entity>, log: Log): Folded {
  // All that `fold` applies: with no step waiting, the acts are only history.
  const waiting = log.steps.length ? JSON.stringify([log.steps, log.acts, log.moved]) : '';
  const last = lastFold.get(synced);
  if (last?.waiting === waiting) return last;
  const all = [...fold(synced, log).entities.values()];
  const next: Folded = {
    waiting,
    all,
    live: all.filter((e) => !e.isTombstone),
    reads: new Map(),
  };
  lastFold.set(synced, next);
  return next;
}

/** The budget as the reports read it. */
function readForReports(synced: ReadonlyMap<string, Entity>, log: Log, rules?: Rules, lines?: Entries): Read {
  const folded = foldOnce(synced, log);
  const key = JSON.stringify([rules, lines]);
  let read = folded.reads.get(key);
  if (!read) {
    read = readFold(folded, rules, lines);
    folded.reads.set(key, read);
  }
  return read;
}

function readFold(folded: Folded, rules?: Rules, lines?: Entries) {
  const { live } = folded;
  const byId = new Map(live.map((e) => [e.entityId, e]));
  const meta = live.find((e) => e.entityType === 'budgetMetaData');
  const currencyLocale = String(meta?.currencyLocale ?? 'en_US');
  const digits = decimalDigits(currencyLocale);
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const accounts = live.filter((e) => e.entityType === 'account').sort(byIndex);
  const onBudget = new Map(accounts.map((a) => [a.entityId, a.onBudget !== false]));

  // Desktop's order: by sortableIndex, with Uncategorized at 0; Income and the internal one are never shown.
  const masters = [
    ...live.filter(
      (e) => e.entityType === 'masterCategory' && (e.type ?? 'OUTFLOW') === 'OUTFLOW' && !isBuiltInMaster(e.entityId),
    ),
    {
      entityId: '__Uncategorized__',
      entityType: 'masterCategory',
      name: UNCATEGORIZED_NAME,
      sortableIndex: 0,
    } as Entity,
  ].sort(byIndex);
  // New YNAB has no Hidden Categories group: its reports list a hidden category under the group it was hidden from. On its
  // rules a hidden category whose group is still there goes back under it, after the group's own, its name unmangled.
  const shownMasters = new Set(masters.map((m) => m.entityId));
  const hiddenFrom = (c: Entity) => {
    if (rules !== 'nynab' || c.masterCategoryId !== HIDDEN_MASTER) return null;
    const from = hiddenCategoryParts(String(c.name ?? ''))?.masterId;
    return from && from !== HIDDEN_MASTER && shownMasters.has(from) ? from : null;
  };
  const subsOf = (masterId: string) =>
    masterId === '__Uncategorized__'
      ? [{ entityId: UNCATEGORIZED_ROW, name: null } as unknown as Entity]
      : [
          ...live
            .filter((c) => c.entityType === 'category' && c.masterCategoryId === masterId && !hiddenFrom(c))
            .sort(byIndex),
          ...live
            .filter((c) => c.entityType === 'category' && hiddenFrom(c) === masterId)
            .sort(byIndex)
            .map((c) => ({ ...c, name: hiddenLabel(String(c.name ?? '')) })),
        ];
  const groups = masters.map((m) => ({
    id: m.entityId,
    name: m.entityId === HIDDEN_MASTER ? HIDDEN_NAME : String(m.name ?? ''),
    categories: subsOf(m.entityId),
  }));
  const masterOf = new Map(groups.flatMap((g) => g.categories.map((c) => [c.entityId, g] as const)));
  /** A category the reports know, or null for none: an id with no category behind it reads as none, as desktop's lookup does. */
  const known = (id: unknown): string | null => {
    if (!id) return null;
    const s = String(id);
    return s === SPLIT || s === IMMEDIATE_INCOME || s === DEFERRED_INCOME || masterOf.has(s) ? s : null;
  };

  const target = (e: Entity): string | null =>
    isTransferPayee(e.payeeId)
      ? String(e.payeeId).slice('Payee/Transfer:'.length)
      : ((e.targetAccountId as string | null | undefined) ?? null) || null;
  const payeeName = (e: Entity): string | null => {
    const to = isTransferPayee(e.payeeId) ? String(e.payeeId).slice('Payee/Transfer:'.length) : null;
    if (to) return `Transfer : ${String(byId.get(to)?.accountName ?? '')}`;
    return e.payeeId ? String(byId.get(String(e.payeeId))?.name ?? '') || null : null;
  };
  const linePayees = linePayeesOf(folded.all, lines);
  const items: Item[] = live
    .filter((e) => e.entityType === 'transaction' && typeof e.date === 'string')
    .map((t) => {
      const base = {
        date: String(t.date),
        month: String(t.date).slice(0, 7),
        accountId: String(t.accountId),
        payeeId: (t.payeeId as string | null | undefined) ?? null,
        payee: payeeName(t),
      };
      const memo = (e: Entity) => (e.memo ? String(e.memo) : null);
      const split = t.categoryId === SPLIT;
      return {
        ...base,
        id: t.entityId,
        parentId: null,
        memo: memo(t),
        amount: Number(t.amount ?? 0),
        category: known(t.categoryId),
        target: target(t),
        lines: split
          ? ((t.subTransactions as Entity[] | undefined) ?? [])
              .filter((s) => !s.isTombstone)
              .map((s) => ({
                ...base,
                // A line with a payee of its own counts under it, which YNAB 4's reports can't.
                ...(linePayees[s.entityId] && {
                  payeeId: linePayees[s.entityId].id,
                  payee: linePayees[s.entityId].name,
                }),
                id: s.entityId,
                parentId: t.entityId,
                memo: memo(s) ?? memo(t),
                amount: Number(s.amount ?? 0),
                category: known(s.categoryId),
                target: target(s),
                lines: null,
              }))
          : null,
      };
    });
  const payees = live.filter((e) => e.entityType === 'payee' && !isTransferPayee(e.entityId));
  return {
    folded,
    live,
    byId,
    meta,
    currencyLocale,
    digits,
    accounts,
    onBudget,
    groups,
    masterOf,
    items,
    payees,
    rules,
  };
}

type Read = ReturnType<typeof readFold>;

/** The months with anything in them: income, money budgeted or spent. */
function monthsWithData(r: Read): readonly string[] {
  if (r.folded.withData) return r.folded.withData;
  const { months } = computeBudget(r.live, r.digits);
  const hasData = (m: MonthNumbers) =>
    m.deferredIncomeFromPreviousMonth !== 0 ||
    m.supplementalIncome !== 0 ||
    m.totalBudgeted !== 0 ||
    m.totalSpent !== 0;
  r.folded.withData = months.filter(hasData).map((m) => m.month);
  return r.folded.withData;
}

/**
 * ReportPanel.createMonthNameList: from the first month with data, or a year ago, to the last, or next month. On new
 * YNAB's rules, as its All Dates: from the first month with data to this one, with no padding.
 */
function monthRange(r: Read, today: string, rules: Rules | undefined, withData = monthsWithData(r)): string[] {
  const thisMonth = today.slice(0, 7);
  const yearAgo = addMonths(thisMonth, -12);
  const nextMonth = addMonths(thisMonth, 1);
  let first = withData[0] ?? yearAgo;
  let last = withData.at(-1) ?? nextMonth;
  if (rules === 'nynab') {
    // A transaction is data too: a tracking account's months count for Net Worth, though no budget month holds them.
    const used = [...withData, ...r.items.map((t) => t.month)].filter((m) => m <= thisMonth).sort();
    first = used[0] ?? thisMonth;
    last = thisMonth;
  } else {
    if (first > yearAgo) first = yearAgo;
    if (last < nextMonth) last = nextMonth;
  }
  const out: string[] = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function reportChoices(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  today: string,
  rules?: Rules,
): ReportChoices {
  const r = readForReports(synced, log);
  const withData = monthsWithData(r);
  const months = monthRange(r, today, rules, withData);
  const year = today.slice(0, 4);
  const clamp = (m: string) =>
    m < months[0] ? months[0] : m > months[months.length - 1] ? months[months.length - 1] : m;
  // Desktop opens on this year. New YNAB's Reflect opens on this year's months that have something in them, up to this
  // month: no empty months before the budget began or after today, which would pull the averages down.
  const first = withData.find((m) => m >= `${year}-01`) ?? `${year}-01`;
  const nynab = rules === 'nynab';
  return {
    months,
    from: clamp(nynab ? (first < today.slice(0, 7) ? first : today.slice(0, 7)) : `${year}-01`),
    to: clamp(nynab ? today.slice(0, 7) : `${year}-12`),
    accounts: r.accounts.map((a) => ({
      id: a.entityId,
      name: String(a.accountName ?? ''),
      onBudget: a.onBudget !== false,
      closed: a.hidden === true,
    })),
    groups: r.groups.map((g) => ({
      id: g.id,
      name: g.name,
      categories: g.categories.map((c) => ({
        id: c.entityId,
        name: c.entityId === UNCATEGORIZED_ROW ? 'Uncategorized' : hiddenLabel(String(c.name ?? '')),
      })),
    })),
    payees: [
      { id: NO_PAYEE, name: '[No Payee]' },
      ...r.payees.map((p) => ({ id: p.entityId, name: String(p.name ?? '') })),
    ],
    firstData: withData[0] ?? null,
    members: Object.fromEntries(
      readForReports(synced, log, rules).groups.map((g) => [g.id, g.categories.map((c) => c.entityId)]),
    ),
  };
}

/** A hidden category's name as desktop shows it: "OldMaster ` Name ` id" is "Name". */
const hiddenLabel = (name: string) => {
  const p = name.split('`');
  return p.length >= 2 ? p[1].trim() : name;
};

/** The report options desktop sets on each report's model (MBaseReport and the data providers' constructors). */
const OPTIONS: Record<ReportKind, { ignoreIncome: boolean; ignoreOnBudgetTransfers: boolean }> = {
  'spending-by-category': { ignoreIncome: true, ignoreOnBudgetTransfers: true },
  'spending-by-payee': { ignoreIncome: true, ignoreOnBudgetTransfers: true },
  'spending-trends': { ignoreIncome: true, ignoreOnBudgetTransfers: true },
  'income-expense': { ignoreIncome: false, ignoreOnBudgetTransfers: true },
  'net-worth': { ignoreIncome: false, ignoreOnBudgetTransfers: false },
  'balance-over-time': { ignoreIncome: false, ignoreOnBudgetTransfers: false },
};

/** Whether the filter takes in a transaction, or one line of a split. */
function includes(t: Item, r: Read, f: ReportFilter, kind: ReportKind): boolean {
  if (!r.onBudget.get(t.accountId)) return false;
  const { ignoreIncome, ignoreOnBudgetTransfers } = OPTIONS[kind];
  // New YNAB's rules, as its Reflect reports: an account's starting balance is neither income nor spending, and a card's
  // payment category (its Pre-YNAB Debt category) holds what goes to the card, not spending. YNAB 4's reports count
  // both, as desktop does. Net Worth counts every balance either way.
  if (
    r.rules === 'nynab' &&
    kind !== 'net-worth' &&
    (t.payee === STARTING_BALANCE_PAYEE || r.masterOf.get(t.category ?? '')?.id === PRE_YNAB_DEBT_MASTER)
  )
    return false;
  if (ignoreIncome && (t.category === IMMEDIATE_INCOME || t.category === DEFERRED_INCOME)) return false;
  // Income has no category row to leave out, so only a list of categories shown drops it, never one left out.
  if (t.category !== SPLIT && !shows(f, 'categories', t.category ?? UNCATEGORIZED_ROW)) return false;
  if (ignoreOnBudgetTransfers && t.target && r.onBudget.get(t.target)) return false;
  if (!shows(f, 'accounts', t.accountId)) return false;
  if (!shows(f, 'payees', t.payeeId ?? NO_PAYEE)) return false;
  // The [No Payee] row also counts a payee that is gone, which has no name left.
  if (t.payee === null && f.without?.payees?.includes(NO_PAYEE)) return false;
  return true;
}

/**
 * Each included transaction or split line in the months shown, with the transaction it belongs to: a split counts when
 * the split itself passes the filters, and then each of its lines that passes.
 */
function* included(r: Read, f: ReportFilter, kind: ReportKind, months: Set<string>): Generator<Item> {
  for (const t of r.items) {
    if (!months.has(t.month) || !includes(t, r, f, kind)) continue;
    if (t.lines) {
      for (const line of t.lines) if (includes(line, r, f, kind)) yield line;
    } else yield t;
  }
}

function row(label: string, kind: ReportRow['kind'], months: number, extra: Partial<ReportRow> = {}): ReportRow {
  return {
    label,
    master: null,
    values: Array(months).fill(0),
    average: 0,
    total: 0,
    kind,
    exported: true,
    labelOnly: false,
    children: [],
    ...extra,
  };
}

/** Not desktop's: one transaction, or one line of a split, that a report counts, signed as spending. */
export interface ReportItem {
  id: string;
  /** For a split's line, the transaction it is a line of. */
  parentId: string | null;
  date: string;
  month: string;
  /** The row it is counted in: its category's id (UNCATEGORIZED for none), or its payee's name ('' for none) by payee and for income. */
  key: string;
  /** Its category's master category id ('__Uncategorized__' for none), INCOME_SOURCES for income; null by payee. */
  group: string | null;
  /** Its category id, or null for none; set by payee too so a payee's drill-down can name its categories. */
  category?: string | null;
  payee: string | null;
  accountId: string;
  memo: string | null;
  /** Money out is positive, a refund negative, as the report's rows count it. */
  amount: number;
}

/** The reports whose rows list their transactions. */
export type ItemisedReport = 'spending-by-category' | 'spending-by-payee' | 'income-expense';

/** The group of Income v. Expense's income rows, a row per payee: no master category has this id. */
export const INCOME_SOURCES = '__IncomeSources__';

/**
 * The transactions and split lines behind a spending report's or Income v. Expense's rows, for the filter's months:
 * from the same pass as `buildReport` (included), so the items of a row add up to the row, month by month. Income v.
 * Expense's rows are signed the other way, money in positive.
 */
export function reportItems(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  kind: ItemisedReport,
  f: ReportFilter,
  today: string,
  rules?: Rules,
  lines?: Entries,
): ReportItem[] {
  const r = readForReports(synced, log, rules, lines);
  const months = new Set(monthRange(r, today, rules).filter((m) => m >= f.from && m <= f.to));
  const out: ReportItem[] = [];
  for (const t of included(r, f, kind, months)) {
    const base = {
      id: t.id,
      parentId: t.parentId,
      date: t.date,
      month: t.month,
      payee: t.payee,
      accountId: t.accountId,
      memo: t.memo,
      amount: roundAmount(-t.amount, r.digits),
    };
    if (kind === 'spending-by-payee') {
      out.push({ ...base, key: t.payee ?? '', group: null, category: t.category });
      continue;
    }
    // As reportOf counts it: income is a row per payee in Income v. Expense and never spending, and any other item counts
    // only in a category row the report has.
    if (t.category === IMMEDIATE_INCOME || t.category === DEFERRED_INCOME) {
      if (kind === 'income-expense')
        out.push({ ...base, key: t.payee ?? '', group: INCOME_SOURCES, category: t.category });
      continue;
    }
    const key = t.category ?? UNCATEGORIZED_ROW;
    const group = r.masterOf.get(key);
    if (!group || !shows(f, 'categories', key)) continue;
    out.push({ ...base, key, group: group.id, category: t.category });
  }
  return out;
}

/**
 * Desktop's report of `kind` for the filter's months. Spending is money out, so a refund counts against it; income
 * v. expense keeps the sign each amount has.
 */
export function buildReport(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  kind: ReportKind,
  f: ReportFilter,
  today: string,
  rules?: Rules,
  lines?: Entries,
): Report {
  const r = readForReports(synced, log, rules, lines);
  const months = monthRange(r, today, rules).filter((m) => m >= f.from && m <= f.to);
  const n = months.length;
  const at = new Map(months.map((m, i) => [m, i]));
  const add = (a: number, b: number) => roundAmount(a + b, r.digits);
  /** recalcTotal and recalcAverage: the months added up, and the average rounded to the currency (roundBasedOnCulture). */
  const settle = (x: ReportRow, rounded = true) => {
    x.total = x.values.reduce(add, 0);
    x.average = rounded ? roundAmount(x.total / Math.max(n, 1), r.digits) : x.total / Math.max(n, 1);
  };
  const inMonths = new Set(months);

  if (kind === 'net-worth' || kind === 'balance-over-time') return netWorth(r, f, months, kind);
  return {
    ...reportOf(r, kind, f, months, at, add, settle, inMonths),
    ...notesOf(r, kind, f, inMonths, add),
    ...(kind === 'income-expense' && rules === 'nynab' && { netsIncome: true as const }),
  };
}

/** The tracking and uncategorized-inflow notes: from the items the report counts, each counted as the report does. */
function notesOf(
  r: Read,
  kind: ReportKind,
  f: ReportFilter,
  inMonths: Set<string>,
  add: (a: number, b: number) => number,
): Pick<Report, 'tracking' | 'uncategorizedIn'> {
  const byAccount = new Map<string, number>();
  let inflow = 0;
  const shownCategory = (c: string | null) => shows(f, 'categories', c ?? UNCATEGORIZED_ROW);
  for (const t of included(r, f, kind, inMonths)) {
    const income = t.category === IMMEDIATE_INCOME || t.category === DEFERRED_INCOME;
    // Counted where the report counts it: every item for Spending By Payee; a shown category's row otherwise.
    const counted =
      kind === 'spending-by-payee' ||
      (!income && r.masterOf.has(t.category ?? UNCATEGORIZED_ROW) && shownCategory(t.category));
    if (!counted) continue;
    if (t.target && r.onBudget.get(t.target) === false)
      byAccount.set(t.target, add(byAccount.get(t.target) ?? 0, -t.amount));
    if (kind === 'income-expense' && t.category === null && t.amount > 0) inflow = add(inflow, t.amount);
  }
  const tracking = r.accounts
    .filter((a) => byAccount.has(a.entityId) && byAccount.get(a.entityId) !== 0)
    .map((a) => ({
      accountId: a.entityId,
      name: String(a.accountName ?? ''),
      total: byAccount.get(a.entityId) as number,
    }));
  return { ...(tracking.length ? { tracking } : {}), ...(inflow !== 0 ? { uncategorizedIn: inflow } : {}) };
}

function reportOf(
  r: Read,
  kind: Exclude<ReportKind, 'net-worth' | 'balance-over-time'>,
  f: ReportFilter,
  months: string[],
  at: Map<string, number>,
  add: (a: number, b: number) => number,
  settle: (x: ReportRow, rounded?: boolean) => void,
  inMonths: Set<string>,
): Report {
  const n = months.length;

  if (kind === 'spending-by-payee') {
    // Spending by payee: a row per payee by name, "[No Payee]" first, then the most spent first.
    const byName = new Map<string | null, ReportRow>();
    for (const t of included(r, f, kind, inMonths)) {
      const name = t.payee;
      const p = byName.get(name) ?? row(name ?? '[No Payee]', 'line', n, { key: name ?? '' });
      byName.set(name, p);
      const i = at.get(t.month) as number;
      p.values[i] = roundAmount(p.values[i] - t.amount, r.digits);
    }
    const rows = [...byName.values()];
    for (const x of rows) settle(x);
    const blank = byName.get(null);
    const sorted = rows.filter((x) => x !== blank).sort((a, b) => b.total - a.total);
    const out = blank ? [blank, ...sorted] : sorted;
    return {
      kind,
      months,
      columns: ['Payee', ...months.map(columnName), 'Average', 'Total'],
      rows: [...out, totalRow(out, n, add)],
    };
  }

  // Spending by category, spending trends and income v. expense: a row per category under its master's row.
  const sign = kind === 'income-expense' ? 1 : -1;
  const lines = new Map<string, ReportRow>();
  const groupRows = r.groups.map((g) => {
    const children = g.categories
      .filter((c) => shows(f, 'categories', c.entityId))
      .map((c) => {
        const line = row(String(c.name ?? ''), 'line', n, { master: g.name, key: c.entityId });
        lines.set(c.entityId, line);
        return line;
      });
    return { group: g, row: row(g.name, 'group', n, { children, key: g.id }) };
  });
  const touched = new Set<ReportRow>();
  const income = new Map<string | null, ReportRow>();
  for (const t of included(r, f, kind, inMonths)) {
    const i = at.get(t.month) as number;
    if (t.category === IMMEDIATE_INCOME || t.category === DEFERRED_INCOME) {
      // Income by payee, as the transaction (or the split it is a line of) names it.
      const p = income.get(t.payee) ?? row(t.payee || '[No Payee]', 'line', n, { key: t.payee ?? '' });
      income.set(t.payee, p);
      p.values[i] = add(p.values[i], t.amount);
      continue;
    }
    const line = lines.get(t.category ?? UNCATEGORIZED_ROW);
    if (!line) continue;
    line.values[i] = add(line.values[i], sign * t.amount);
    touched.add(line);
  }
  // A category nothing was spent in is left out, and a master with none of them.
  for (const g of groupRows) {
    g.row.children = g.row.children.filter((c) =>
      kind === 'spending-trends' ? c.values.some((v) => v !== 0) : touched.has(c),
    );
    for (let i = 0; i < n; i++) g.row.values[i] = g.row.children.reduce((s, c) => add(s, c.values[i]), 0);
  }
  const used = groupRows.filter((g) => g.row.children.length > 0);
  const collapsed = (g: (typeof used)[number]) => g.group.id === HIDDEN_MASTER || g.group.id === '__Uncategorized__';

  if (kind === 'spending-trends') {
    // The masters in the list's order; Uncategorized shown as one row. The averages are not rounded.
    const rows = used.map((g) => {
      for (const c of g.row.children) settle(c, false);
      if (g.group.id === '__Uncategorized__') g.row.children = [];
      settle(g.row, false);
      return g.row;
    });
    const total = row('TOTAL', 'total', n, { exported: true });
    for (let i = 0; i < n; i++) total.values[i] = rows.reduce((s, x) => add(s, x.values[i]), 0);
    settle(total, false);
    return {
      kind,
      months,
      columns: ['Master Category', 'Category', ...months.map(columnName), 'Average', 'Total'],
      rows: [...rows, total],
    };
  }

  if (kind === 'spending-by-category') {
    // Uncategorized and Hidden Categories are rows of their own, Hidden last; the other
    // masters are written as their categories alone.
    const ordered = [
      ...used.filter((g) => g.group.id !== HIDDEN_MASTER),
      ...used.filter((g) => g.group.id === HIDDEN_MASTER),
    ];
    const leaves: ReportRow[] = [];
    const rows = ordered.map((g) => {
      if (collapsed(g)) {
        g.row.children = [];
        settle(g.row);
        leaves.push(g.row);
      } else {
        g.row.exported = false;
        for (const c of g.row.children) settle(c);
        leaves.push(...g.row.children);
        g.row.total = g.row.children.reduce((s, c) => add(s, c.total), 0);
        g.row.average = roundAmount(g.row.total / Math.max(n, 1), r.digits);
      }
      return g.row;
    });
    return {
      kind,
      months,
      columns: ['Master Category', 'Category', ...months.map(columnName), 'Average', 'Total'],
      rows: [...rows, totalRow(leaves, n, add)],
    };
  }

  // Income v. expense: income by payee, then each master's categories with its total, then the net.
  const rows: ReportRow[] = [row('Income', 'header', n, { labelOnly: true })];
  const totalIncome = row('Total Income', 'total', n);
  const totalExpenses = row('Total Expenses', 'total', n);
  const net = row('Net Income', 'total', n);
  const leaves: { line: ReportRow; into: ReportRow }[] = [];
  if (income.size) {
    const sources = row('All Income Sources', 'group', n, { labelOnly: true, children: [...income.values()] });
    for (let i = 0; i < n; i++) sources.values[i] = sources.children.reduce((s, c) => add(s, c.values[i]), 0);
    for (const c of sources.children) leaves.push({ line: c, into: totalIncome });
    rows.push(sources);
  }
  rows.push(totalIncome, row('Expenses', 'header', n, { labelOnly: true }));
  const ordered = [
    ...used.filter((g) => g.group.id !== HIDDEN_MASTER),
    ...used.filter((g) => g.group.id === HIDDEN_MASTER),
  ];
  for (const g of ordered) {
    if (collapsed(g)) {
      g.row.children = [];
      leaves.push({ line: g.row, into: totalExpenses });
    } else {
      g.row.labelOnly = true;
      for (const c of g.row.children) leaves.push({ line: c, into: totalExpenses });
    }
    rows.push(g.row);
  }
  rows.push(totalExpenses);
  for (const { line, into } of leaves) {
    settle(line);
    for (let i = 0; i < n; i++) {
      into.values[i] = add(into.values[i], line.values[i]);
      net.values[i] = add(net.values[i], line.values[i]);
    }
    net.total = add(net.total, line.total);
    net.average = add(net.average, line.average);
  }
  for (const x of rows) {
    settle(x);
    // A "Total <master>" line among its children, which desktop keeps sorted by name for income.
    if (x.kind === 'group' && x.children.length) {
      const summary = {
        ...row(`Total ${x.label}`, 'summary', n),
        values: [...x.values],
        total: x.total,
        average: x.average,
      };
      x.children.push(summary);
      if (x.label === 'All Income Sources')
        x.children.sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
    }
  }
  rows.push(net);
  return { kind, months, columns: ['Category', ...months.map(columnName), 'Average', 'Total', '__SPACER__'], rows };
}

/** The TOTAL row: each month added up; its average is the rows' rounded averages added up, as desktop's is. */
function totalRow(rows: ReportRow[], n: number, add: (a: number, b: number) => number): ReportRow {
  const total = row('TOTAL', 'total', n);
  for (const x of rows) {
    for (let i = 0; i < n; i++) total.values[i] = add(total.values[i], x.values[i]);
    total.total = add(total.total, x.total);
    total.average = add(total.average, x.average);
  }
  return total;
}

/**
 * Net worth: each account's working balance at the end of each month (every account, closed and off-budget
 * ones too, unless the filter narrows them), and the net worth. The export writes each account; the chart shows the
 * accounts in credit and in debt. Balance Over Time reads the same figures, per account, with its own export name.
 */
function netWorth(
  r: Read,
  f: ReportFilter,
  months: string[],
  kind: 'net-worth' | 'balance-over-time' = 'net-worth',
): Report {
  const n = months.length;
  const accounts = r.accounts.filter((a) => shows(f, 'accounts', a.entityId));
  const rows = accounts.map((a) => row(String(a.accountName ?? ''), 'line', n, { key: a.entityId }));
  const index = new Map(accounts.map((a, i) => [a.entityId, i]));
  const sorted = [...r.items].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  const assets = Array(n).fill(0);
  const liabilities = Array(n).fill(0);
  const net = row(kind === 'balance-over-time' ? 'Total' : 'Net Worth', 'total', n);
  const balances = accounts.map(() => 0);
  let next = 0;
  months.forEach((m, i) => {
    for (; next < sorted.length && sorted[next].month <= m; next++) {
      const at = index.get(sorted[next].accountId);
      if (at !== undefined) balances[at] = roundAmount(balances[at] + sorted[next].amount, r.digits);
    }
    balances.forEach((b, k) => {
      rows[k].values[i] = b;
      if (b >= 0) assets[i] = roundAmount(assets[i] + b, r.digits);
      else liabilities[i] = roundAmount(liabilities[i] - b, r.digits);
      net.values[i] = roundAmount(net.values[i] + b, r.digits);
    });
  });
  return { kind, months, columns: ['Account', ...months.map(columnName)], rows: [...rows, net], assets, liabilities };
}

/** "<budget>-Report-<report> <first> to <last>.csv". */
export function exportReport(
  report: Report,
  budgetName: string,
  synced: ReadonlyMap<string, Entity>,
  log: Log,
): ExportFile {
  const meta = [...fold(synced, log).entities.values()].find(
    (e) => e.entityType === 'budgetMetaData' && !e.isTombstone,
  );
  const locale = String(meta?.currencyLocale ?? 'en_US');
  const { decimalSeparator, symbolRight } = desktopAmountFormat(locale);
  const money = amountWriter(
    locale,
    desktopCurrencySymbol(locale, (meta?.currencyISOSymbol as string | null | undefined) ?? null),
    decimalSeparator,
    symbolRight,
  );
  const sep = decimalSeparator === ',' ? '\t' : ',';
  const lines = [report.columns.map(quote).join(sep)];
  const monthAt = new Map(report.months.map((m, i) => [columnName(m), i]));
  const write = (x: ReportRow) =>
    report.columns
      .map((c) => {
        if (c === 'Category' || c === 'Payee' || c === 'Account') return quote(x.label);
        if (x.labelOnly) return '';
        if (c === 'Master Category') return quote(x.master ?? x.label);
        if (c === 'Total') return money(x.total);
        if (c === 'Average') return money(x.average);
        // A column with no number, desktop's spacer, is written empty.
        const i = monthAt.get(c);
        return i === undefined ? '' : money(x.values[i]);
      })
      .join(sep);
  for (const x of report.rows) {
    if (x.exported) lines.push(write(x));
    for (const c of x.children) lines.push(write(c));
  }
  const first = columnName(report.months[0] ?? '');
  const last = columnName(report.months.at(-1) ?? '');
  return {
    name: `${budgetName.split('.')[0]}-Report-${REPORT_NAMES[report.kind]} ${first} to ${last}.csv`,
    type: 'text/csv',
    text: `${BOM}${lines.join('\n')}\n`,
  };
}
