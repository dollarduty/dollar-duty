// The Spending report's figures (desktop/reports/SpendingReport.tsx and the phone's ui/tabs/reports/spending-page.tsx). Every amount
// comes from desktop's own report (engine/budget/reports/reports.ts buildReport) widened to the 12 months before the range, and
// from its items (reportItems), which add up to its rows month by month. This file only picks, adds and compares: it
// filters nothing itself, so a row with spending here is always the row the report and its Export have. A row with
// nothing spent in the range is listed only for its change (figures), from the widened report's earlier months.
//
// What a row's figure is compared with:
// - typical: the median of its 6 full months before the range (median, so one big repair does not move it). Months
//   before the budget's first, before the row's own first spending, and from this month on are left out. Fewer than 3
//   left: "new", nothing to compare. Half or more of them at nothing: an irregular row (a yearly bill), whose typical is
//   its last 12 months over 12, never flagged.
// - prev: the months just before the range, as many as it has. year: the same months a year before.
// A month still going (this month) is compared up to today's day of the month on every side: its typical is the median
// of the window months up to the same day, its prev and year counterparts are counted up to that day too. Months after
// this one compare with nothing.
import { type Currency, roundAmount } from '../../core/currency';
import { addMonths } from '../../core/math';
import { HIDDEN_MASTER, UNCATEGORIZED } from '../../core/schema';
import type { Report, ReportItem, ReportRow } from './reports';

export type Lens = 'category' | 'group' | 'payee';
export type Compare = 'typical' | 'prev' | 'year' | 'budget';
export type Sort = 'spent' | 'change' | 'name' | 'order';

/** A row the lens lists, with its figure each month of the widened report. */
export interface LensRow {
  key: string;
  label: string;
  /** Its items are those of a master category (item.group), not of one category or payee (item.key). */
  isGroup: boolean;
  /** For a category, its master category's key; null otherwise. */
  group: string | null;
  values: number[];
  /** A group's categories (Group lens): what drilling into it lists. */
  children: LensRow[];
}

/** The months and days the figures are counted over. */
export interface Period {
  /** The widened report's months, oldest first. */
  months: string[];
  from: string;
  to: string;
  /** yyyy-mm-dd. */
  today: string;
  /** The budget's first month with anything in it. */
  firstData: string | null;
}

export interface Figure {
  row: LensRow;
  spent: number;
  /** Of the TOTAL (net of money back); null for money back; 0 for a row with nothing spent in the range. */
  share: number | null;
  /** What it is compared with, over the same months; null when there is nothing to compare. */
  base: number | null;
  delta: number | null;
  /** Why there is no base, or what kind it is. */
  basis: 'typical' | 'yearly' | 'new' | 'prev' | 'year' | 'budget' | 'none';
  flagged: boolean;
}

const MAX_SHOWN = 15;

// The report's group for transactions with no category: its name on the budget is YNAB 4's "Uncategorized Transactions";
// here it is "Uncategorized", the word its one row has in the Category lens and YNAB's Spending Breakdown uses.
const UNCATEGORIZED_GROUP = '__Uncategorized__';
const toRow = (r: ReportRow, group: string | null): LensRow => ({ key: r.key ?? r.label, label: r.key === UNCATEGORIZED_GROUP ? 'Uncategorized' : r.label || '(no payee)', isGroup: r.kind === 'group', group, values: r.values, children: r.kind === 'group' ? r.children.map((c) => toRow(c, r.key ?? null)) : [] });

/**
 * The rows of a spending report as the lens lists them: categories (with the groups written as one row: Uncategorized,
 * and Hidden Categories on YNAB 4's rules), master categories with their categories under them, or payees.
 */
export function lensRows(report: Report, lens: Lens): LensRow[] {
  const listed = report.rows.filter((r) => r.kind === 'line' || r.kind === 'group');
  if (lens === 'payee') return listed.filter((r) => r.kind === 'line').map((r) => toRow(r, null));
  if (lens === 'group') return listed.filter((r) => r.kind === 'group').map((r) => toRow(r, null));
  return listed.flatMap((r) => (r.kind === 'group' && r.children.length ? r.children.map((c) => toRow(c, r.key ?? null)) : [toRow(r, null)]));
}

/** Whether `item` is counted in `row`. */
export const itemOf = (row: Pick<LensRow, 'key' | 'isGroup'>, item: ReportItem) => (row.isGroup ? item.group === row.key : item.key === row.key);

/** Each row's spending, month by month, up to today's day of the month: what a month still going is compared with. */
export function byDay(items: readonly ReportItem[], today: string, digits: number): (row: Pick<LensRow, 'key' | 'isGroup'> | null) => Map<string, number> {
  // On a month's last day the month is whole: every other month counts in full too (October's 31st on November 30).
  const day = isLastDay(today) ? '99' : today.slice(8, 10);
  const early = items.filter((i) => i.date.slice(8, 10) <= day);
  const cache = new Map<string, Map<string, number>>();
  return (row) => {
    const id = row ? `${row.isGroup ? 'g' : 'k'}:${row.key}` : '*';
    let out = cache.get(id);
    if (!out) {
      out = new Map();
      for (const i of early) if (!row || itemOf(row, i)) out.set(i.month, roundAmount((out.get(i.month) ?? 0) + i.amount, digits));
      cache.set(id, out);
    }
    return out;
  };
}

/** Whether `today` (yyyy-mm-dd) is its month's last day. */
export function isLastDay(today: string): boolean {
  const [y, m, d] = today.split('-').map(Number);
  return d === new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** The range's months, and which of them have happened (this month included) since the budget began. */
export function rangeMonths(p: Period): { all: string[]; counted: string[] } {
  const all: string[] = [];
  for (let m = p.from; m <= p.to; m = addMonths(m, 1)) all.push(m);
  const now = p.today.slice(0, 7);
  return { all, counted: all.filter((m) => m <= now && (!p.firstData || m >= p.firstData)) };
}

/** Calendar days the range has had: whole months, and this month up to today. For "a day". */
export function daysCounted(p: Period): number {
  const now = p.today.slice(0, 7);
  return rangeMonths(p).counted.reduce((n, m) => {
    if (m === now) return n + Number(p.today.slice(8, 10));
    const [y, mo] = m.split('-').map(Number);
    return n + new Date(Date.UTC(y, mo, 0)).getUTCDate();
  }, 0);
}

/** A row's typical month: the median of its usable months, or a yearly row's last 12 months over 12; null when new. */
export function typical(values: number[], p: Period, upToDay?: Map<string, number>): { value: number; yearly: boolean } | null {
  const at = new Map(p.months.map((m, i) => [m, values[i]]));
  const now = p.today.slice(0, 7);
  const firstOwn = p.months.find((m, i) => m < p.from && values[i] !== 0);
  if (!firstOwn) return null;
  const usable = (m: string) => m < now && (!p.firstData || m >= p.firstData) && at.has(m);
  const window = [-6, -5, -4, -3, -2, -1].map((k) => addMonths(p.from, k)).filter((m) => usable(m) && m >= firstOwn);
  if (window.length < 3) return null;
  const full = window.map((m) => at.get(m) ?? 0);
  if (full.filter((v) => v === 0).length >= 3) {
    const year = Array.from({ length: 12 }, (_, k) => addMonths(p.from, k - 12)).filter(usable);
    return { value: year.reduce((s, m) => s + (at.get(m) ?? 0), 0) / Math.max(year.length, 1), yearly: true };
  }
  return { value: median(upToDay ? window.map((m) => upToDay.get(m) ?? 0) : full), yearly: false };
}

/**
 * What the range's months add up to on the other side of the comparison, a month still going counted up to today's
 * day; null when any month it needs is before the budget began or outside the report.
 */
export function baseOf(values: number[], p: Period, compare: Compare, upToDay: Map<string, number>, digits: number): { value: number; basis: Figure['basis'] } | null {
  const { all, counted } = rangeMonths(p);
  if (!counted.length) return null;
  const now = p.today.slice(0, 7);
  const at = new Map(p.months.map((m, i) => [m, values[i]]));
  if (compare === 'typical') {
    const full = typical(values, p);
    if (!full) return null;
    if (full.yearly) return { value: roundAmount(full.value * counted.length, digits), basis: 'yearly' };
    const partial = counted.includes(now) ? (typical(values, p, upToDay)?.value ?? 0) : 0;
    const whole = counted.filter((m) => m !== now).length;
    return { value: roundAmount(full.value * whole + partial, digits), basis: 'typical' };
  }
  if (compare === 'budget') return null;
  const shift = compare === 'prev' ? -all.length : -12;
  let sum = 0;
  for (const m of counted) {
    const c = addMonths(m, shift);
    if ((p.firstData && c < p.firstData) || !at.has(c)) return null;
    sum += m === now ? (upToDay.get(c) ?? 0) : (at.get(c) ?? 0);
  }
  return { value: roundAmount(sum, digits), basis: compare };
}

/** A difference worth pointing at: a quarter more than the base, and at least 2% of everything spent in the range. */
export const isFlagged = (delta: number, base: number, total: number) => delta > 0 && delta >= Math.max(0.25 * Math.abs(base), 0.02 * Math.abs(total));

/** Each month's categories as the budget's view has them (BudgetView.months): [budgeted, activity, available, …]. */
export type BudgetMonths = readonly { month: string; categories: Record<string, readonly [number, ...unknown[]]> }[];

/** What `categories` had budgeted over the range's months, added up. */
export function budgetedOf(categories: readonly string[], months: BudgetMonths, p: Pick<Period, 'from' | 'to'>, digits: number): number {
  let sum = 0;
  for (const m of months) if (m.month >= p.from && m.month <= p.to) for (const k of categories) sum += m.categories[k]?.[0] ?? 0;
  return roundAmount(sum, digits);
}

/**
 * What a category row, or a group by every one of its categories the filter keeps (spent in or not, as YNAB's Assigned
 * counts them), had budgeted over the range's months; null for a payee and for Uncategorized, which has no budget.
 * `members` is the report's own grouping (ReportChoices.members).
 */
export function budgetedFor(row: LensRow, months: BudgetMonths, p: Pick<Period, 'from' | 'to'>, digits: number, members: Record<string, string[]>, kept: string[] | null): number | null {
  const keys = (row.isGroup ? (members[row.key] ?? []).filter((k) => !kept || kept.includes(k)) : row.group === null ? [] : [row.key]).filter((k) => k !== UNCATEGORIZED);
  return keys.length ? budgetedOf(keys, months, p, digits) : null;
}

/** Over budget worth pointing at: a tenth over, and at least half a percent of everything spent in the range. */
export const isOverBudget = (delta: number, budgeted: number, total: number) => delta > 0 && delta >= Math.max(0.1 * Math.abs(budgeted), 0.005 * Math.abs(total));

/** The range's figure for each row, its share of the TOTAL and its comparison. */
export function figures(rows: LensRow[], p: Period, compare: Compare, upToDay: (row: LensRow | null) => Map<string, number>, currency: Pick<Currency, 'digits' | 'sign'>, budgeted?: (row: LensRow) => number | null): { rows: Figure[]; total: number } {
  const inRange = p.months.map((m) => m >= p.from && m <= p.to);
  const spentOf = (r: LensRow) => roundAmount(r.values.reduce((s, v, i) => (inRange[i] ? s + v : s), 0), currency.digits);
  const all = rows.map((row) => ({ row, spent: spentOf(row) }));
  const total = roundAmount(all.reduce((s, r) => s + r.spent, 0), currency.digits);
  return {
    total,
    rows: all
      .map(({ row, spent }) => {
        const none = currency.sign(spent) === 0;
        // Nothing in the range: listed only when there was something to compare with (October's car repair, nothing in
        // November), so the change column adds up to the TOTAL's. Not against a budget (every unspent category would
        // list) and not a yearly bill, which is nothing most months.
        if (none && compare === 'budget') return null;
        const back = currency.sign(spent) < 0;
        const plan = compare === 'budget' ? (budgeted?.(row) ?? null) : null;
        const base = compare === 'budget' ? (plan === null ? null : { value: plan, basis: 'budget' as const }) : baseOf(row.values, p, compare, upToDay(row), currency.digits);
        if (none && (!base || currency.sign(base.value) === 0 || base.basis === 'yearly')) return null;
        const delta = base ? roundAmount(spent - base.value, currency.digits) : null;
        return {
          row,
          spent,
          share: back || currency.sign(total) <= 0 ? null : spent / total,
          base: base?.value ?? null,
          delta,
          basis: base?.basis ?? (compare === 'typical' && rangeMonths(p).counted.length ? 'new' : 'none'),
          flagged: !back && base !== null && delta !== null && base.basis !== 'yearly' && (base.basis === 'budget' ? isOverBudget(delta, base.value, total) : isFlagged(delta, base.value, total)),
        };
      })
      .filter((f): f is Figure => f !== null),
  };
}

/** Whether the rows' changes add up to the TOTAL's: the months before and the year before are sums; typical and budget are not. */
export const changesAddUp = (compare: Compare) => compare === 'prev' || compare === 'year';

/** The rows' changes added up; null when any has none. */
export function changeOf(figs: readonly Figure[], digits: number): number | null {
  if (!figs.length || figs.some((f) => f.delta === null)) return null;
  return roundAmount(figs.reduce((s, f) => s + (f.delta ?? 0), 0), digits);
}

/** The whole range against its comparison, from the TOTAL's own months. */
export function totalFigure(rows: LensRow[], p: Period, compare: Compare, upToDay: Map<string, number>, digits: number, budgetedAll?: number | null): { base: number | null; delta: number | null; total: number } {
  const values = p.months.map((_, i) => roundAmount(rows.reduce((s, r) => s + r.values[i], 0), digits));
  const inRange = p.months.map((m) => m >= p.from && m <= p.to);
  const total = roundAmount(values.reduce((s, v, i) => (inRange[i] ? s + v : s), 0), digits);
  // Against budget, everything the categories shown had budgeted, spent in or not; a payee lens compares with nothing.
  const base = compare === 'budget' ? (budgetedAll == null ? null : { value: budgetedAll }) : baseOf(values, p, compare, upToDay, digits);
  return { total, base: base?.value ?? null, delta: base ? roundAmount(total - base.value, digits) : null };
}

/**
 * The rows in the order asked: the money spent ranked, the rest past the first 15 as one more row, the money back, and
 * the rows with nothing spent that had something before (the largest drop first).
 */
export function arrange(figs: Figure[], sort: Sort, opened: boolean): { shown: Figure[]; more: Figure[]; back: Figure[]; gone: Figure[] } {
  const gone = figs.filter((f) => f.spent === 0).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0) || a.row.label.localeCompare(b.row.label));
  const out = figs.filter((f) => f.spent !== 0 && (f.share !== null || f.spent > 0));
  const back = figs.filter((f) => f.spent < 0 && !out.includes(f)).sort((a, b) => a.spent - b.spent);
  const order = new Map(figs.map((f, i) => [f, i]));
  const by: Record<Sort, (a: Figure, b: Figure) => number> = {
    spent: (a, b) => b.spent - a.spent,
    change: (a, b) => (b.delta ?? Number.NEGATIVE_INFINITY) - (a.delta ?? Number.NEGATIVE_INFINITY) || b.spent - a.spent,
    name: (a, b) => a.row.label.localeCompare(b.row.label),
    order: (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
  };
  const ranked = [...out].sort(by[sort]);
  if (opened || ranked.length <= MAX_SHOWN + 1) return { shown: ranked, more: [], back, gone };
  return { shown: ranked.slice(0, MAX_SHOWN), more: ranked.slice(MAX_SHOWN), back, gone };
}

/** How the drill-down names a transaction's account and category. */
export interface SliceNames {
  account(id: string): string;
  category(id: string | null): string;
}

/** One transaction, or one line of a split, behind a Spending row: what the drill-down lists, newest first. */
export interface SliceLine {
  id: string;
  /** For a split line, the transaction it is a line of. */
  parentId: string | null;
  date: string;
  payee: string;
  accountId: string;
  account: string;
  categoryId: string | null;
  category: string;
  memo: string | null;
  /** Money out is positive, a refund negative, as the report's rows count it. */
  amount: number;
}

/**
 * The transactions and split lines behind one Spending slice: the report's own items (reportItems, the same pass as
 * buildReport) filtered by the row's key and lens and the range, then newest first. Its lines add up to the slice's
 * figure exactly, refunds and split lines included. Several keys are several rows drawn as one slice (Everything else).
 */
export function sliceLines(
  keys: string | readonly string[],
  lens: Lens,
  items: readonly ReportItem[],
  p: Pick<Period, 'from' | 'to'>,
  names?: SliceNames,
): SliceLine[] {
  // In the category lens, Uncategorized and Hidden Categories are groups in the report, not categories.
  const rows = (typeof keys === 'string' ? [keys] : keys).map((key) => ({ key, isGroup: lens === 'group' || (lens === 'category' && (key === UNCATEGORIZED_GROUP || key === HIDDEN_MASTER)) }));
  return linesOf(
    items.filter((i) => rows.some((row) => itemOf(row, i)) && i.month >= p.from && i.month <= p.to),
    names,
    lens === 'payee',
  );
}

/** Report items as the drill-down lists them, newest first. `byPayee`: an item's key is its payee, not its category. */
export function linesOf(items: readonly ReportItem[], names?: SliceNames, byPayee = false): SliceLine[] {
  return [...items]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((i) => {
      const categoryId = i.category ?? (byPayee ? null : i.key);
      return {
        id: i.id,
        parentId: i.parentId,
        date: i.date,
        payee: i.payee ?? '(no payee)',
        accountId: i.accountId,
        account: names?.account(i.accountId) ?? i.accountId,
        categoryId,
        category: names?.category(categoryId) ?? (categoryId ?? ''),
        memo: i.memo,
        amount: i.amount,
      };
    });
}

/**
 * A row's transactions in the range, the largest first. One is unusual when it is at least 3 times the row's usual
 * transaction (the median of the 6 months before, 5 of them at least), a fifth of the row, and more than its payee was
 * ever paid there in those months by a fifth: the rent paid every month is large, never unusual.
 */
export function transactionsOf(row: LensRow, items: readonly ReportItem[], p: Period): { list: ReportItem[]; outliers: Set<string> } {
  const mine = items.filter((i) => itemOf(row, i));
  const list = mine.filter((i) => i.month >= p.from && i.month <= p.to).sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : -1));
  const window = mine.filter((i) => i.month < p.from && i.month >= addMonths(p.from, -6) && i.amount > 0);
  const outliers = new Set<string>();
  if (window.length >= 5) {
    const usual = median(window.map((i) => i.amount));
    const spent = list.reduce((s, i) => s + i.amount, 0);
    const most = new Map<string, number>();
    for (const i of window) most.set(i.payee ?? '', Math.max(most.get(i.payee ?? '') ?? 0, i.amount));
    for (const i of list) if (i.amount >= 3 * usual && i.amount >= 0.2 * spent && (most.get(i.payee ?? '') ?? 0) < 0.8 * i.amount) outliers.add(i.id);
  }
  return { list, outliers };
}

/** Who a row's money went to in the range, the most first, with how many times. */
export function payeesOf(list: readonly ReportItem[], digits: number): { payee: string; amount: number; count: number }[] {
  const by = new Map<string, { payee: string; amount: number; count: number }>();
  for (const i of list) {
    const name = i.payee ?? '(no payee)';
    const p = by.get(name) ?? { payee: name, amount: 0, count: 0 };
    p.amount = roundAmount(p.amount + i.amount, digits);
    p.count++;
    by.set(name, p);
  }
  return [...by.values()].sort((a, b) => b.amount - a.amount);
}

/**
 * A category that has run above its typical: each of the last 3 full months above the median of the 6 before them,
 * and those 3 together at least 15% above it. What to budget is their median, rounded up to a whole unit.
 */
export function creeping(values: number[], months: string[], today: string): { usual: number; recent: number[]; suggest: number } | null {
  const now = today.slice(0, 7);
  const at = new Map(months.map((m, i) => [m, values[i]]));
  const recent = [-3, -2, -1].map((k) => addMonths(now, k));
  const before = [-9, -8, -7, -6, -5, -4].map((k) => addMonths(now, k));
  if (![...recent, ...before].every((m) => at.has(m))) return null;
  const usual = median(before.map((m) => at.get(m) ?? 0));
  const last = recent.map((m) => at.get(m) ?? 0);
  if (usual <= 0 || !last.every((v) => v > usual) || median(last) < usual * 1.15) return null;
  return { usual, recent: last, suggest: Math.ceil(median(last)) };
}

/**
 * Which payees made a row's change against the months before or the year before: each payee's spending in the range
 * against the same counterpart months the row's base counts (a month still going up to today's day). The payees' changes
 * add up to the row's. Only for those two comparisons, whose base is a sum of transactions; typical is a median and
 * budget a plan, which no list of payees adds up to.
 */
export function movedBy(row: LensRow, items: readonly ReportItem[], p: Period, compare: Compare, digits: number): { payee: string; now: number; before: number; delta: number }[] | null {
  if (compare !== 'prev' && compare !== 'year') return null;
  const { all, counted } = rangeMonths(p);
  if (!counted.length) return null;
  const shift = compare === 'prev' ? -all.length : -12;
  const now = p.today.slice(0, 7);
  const cut = isLastDay(p.today) ? '99' : p.today.slice(8, 10);
  const counterpart = new Map(counted.map((m) => [addMonths(m, shift), m === now]));
  const by = new Map<string, { payee: string; now: number; before: number; delta: number }>();
  const at = (i: ReportItem) => {
    const name = i.payee ?? '(no payee)';
    const x = by.get(name) ?? { payee: name, now: 0, before: 0, delta: 0 };
    by.set(name, x);
    return x;
  };
  for (const i of items) {
    if (!itemOf(row, i)) continue;
    if (i.month >= p.from && i.month <= p.to) at(i).now = roundAmount(at(i).now + i.amount, digits);
    else if (counterpart.has(i.month) && (!counterpart.get(i.month) || i.date.slice(8, 10) <= cut)) at(i).before = roundAmount(at(i).before + i.amount, digits);
  }
  return [...by.values()]
    .map((x) => ({ ...x, delta: roundAmount(x.now - x.before, digits) }))
    .filter((x) => x.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}
