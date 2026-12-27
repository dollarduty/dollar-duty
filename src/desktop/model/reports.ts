// What the Reports page charts from desktop's reports (engine/budget/reports/reports.ts): the numbers are the report's own
// rows; this only picks which rows a chart draws. Spending by category or payee ranks the period's totals (the largest
// few, the rest as Other); spending trends and net worth go month by month; income and expense pairs each month's two
// totals.
import { type Currency, roundAmount } from '../../engine/budget/model';
import type {
  Report,
  ReportItem,
  ReportChoices,
  ReportFilter,
  ReportKind,
  ReportRow,
} from '../../engine/budget/reports';

/** A report's filter as it opens: the months desktop offers first, every account (budget accounts for all but Net Worth), every category and payee. */
export function defaultFilter(choices: ReportChoices): ReportFilter {
  return { from: choices.from, to: choices.to, accounts: null, categories: null, payees: null };
}

/** The Spending report's selected row after a click: the same row again clears it, another row selects it, null unselects. */
export function toggleReportSelection(current: string | undefined, key: string | null): string | undefined {
  return key === null || current === key ? undefined : key;
}

/**
 * The rows the report's TOTAL adds up: its lines, and any group written as one row with nothing under it (Spending By
 * Category's Uncategorized Transactions and Hidden Categories), so the bars always add up to the TOTAL.
 */
const lines = (rows: ReportRow[]): ReportRow[] =>
  rows.flatMap((r) => (r.kind === 'line' || (r.kind === 'group' && r.children.length === 0) ? [r] : lines(r.children)));
const totalRow = (r: Report, label: string) => r.rows.find((x) => x.kind === 'total' && x.label === label);

/** The largest `n` totals, largest first, then the rest as one "Other" bar; none at zero. */
export function ranked(
  report: Report,
  n: number,
  currency: Pick<Currency, 'digits' | 'sign'>,
): { label: string; amount: number }[] {
  const all = lines(report.rows)
    .filter((r) => currency.sign(r.total) !== 0)
    .map((r) => ({ label: r.label || '(no payee)', amount: r.total }))
    .sort((a, b) => b.amount - a.amount);
  if (all.length <= n + 1) return all;
  const other = roundAmount(
    all.slice(n).reduce((s, r) => s + r.amount, 0),
    currency.digits,
  );
  return [...all.slice(0, n), { label: `Other (${all.length - n})`, amount: other }];
}

/** One point a month: the month and the values the chart draws for it. */
export type MonthPoint = { month: string } & Record<string, number | string>;

/** Spending trends: the month's total spending. Net worth: the month's net worth, with what is owned and owed. Income and expense: the month's income and its spending. */
export function monthly(report: Report): MonthPoint[] {
  const at = (row: ReportRow | undefined, i: number) => row?.values[i] ?? 0;
  if (report.kind === 'net-worth') {
    const net = totalRow(report, 'Net Worth');
    return report.months.map((month, i) => ({
      month,
      net: at(net, i),
      assets: report.assets?.[i] ?? 0,
      liabilities: report.liabilities?.[i] ?? 0,
    }));
  }
  if (report.kind === 'income-expense') {
    const income = totalRow(report, 'Total Income');
    const expenses = totalRow(report, 'Total Expenses');
    const net = totalRow(report, 'Net Income');
    return report.months.map((month, i) => ({
      month,
      income: at(income, i),
      expenses: -at(expenses, i) || 0,
      net: at(net, i),
    }));
  }
  const total = totalRow(report, 'TOTAL');
  return report.months.map((month, i) => ({ month, spending: at(total, i) }));
}

export const RANKED: ReadonlySet<ReportKind> = new Set(['spending-by-category', 'spending-by-payee']);

/** A group's stack in the spending-trends chart: a master category (or Uncategorized Transactions). */
export interface TrendGroup {
  /** Stable identity for colour and the chart's data key. */
  key: string;
  label: string;
}

/** One month of spending trends: the bars' stack by group, its total, and how far it is from the average. */
export interface TrendPoint {
  month: string;
  /** The month's total spending. */
  total: number;
  /** The month's spending in each group, by group key. */
  values: Record<string, number>;
  /** total − average, rounded to the currency. */
  delta: number;
  /** The absolute difference from the average as a percentage of it, or null when the average is nil. */
  pct: number | null;
}

export interface TrendData {
  groups: TrendGroup[];
  /** Oldest first, as the report's months are. */
  points: TrendPoint[];
  /** Total spending over the months. */
  total: number;
  /** Average monthly spending over the months (unrounded, as the report's TOTAL row holds it). */
  average: number;
}

/**
 * Spending trends as the chart and the month table show it: the stacking groups, each month's total and its difference
 * from the range's average monthly spending. The figures are the report's own; this only arranges them for drawing.
 */
export function trendData(report: Report, digits = 2): TrendData {
  const total = totalRow(report, 'TOTAL');
  const rows = report.rows.filter((r) => r.kind === 'group' || r.kind === 'line');
  const used = new Set<string>();
  const groups = rows.map((r, i): TrendGroup => {
    let key = r.key ?? r.label ?? `group-${i}`;
    if (used.has(key)) key = `${key}-${i}`;
    used.add(key);
    return { key, label: r.label };
  });
  const average = total?.average ?? 0;
  const points = report.months.map((month, i): TrendPoint => {
    const monthTotal = total?.values[i] ?? 0;
    const delta = roundAmount(monthTotal - average, digits);
    return {
      month,
      total: monthTotal,
      values: Object.fromEntries(rows.map((r, k) => [groups[k].key, r.values[i] ?? 0])),
      delta,
      pct: average === 0 ? null : (Math.abs(monthTotal - average) / Math.abs(average)) * 100,
    };
  });
  return { groups, points, total: total?.total ?? 0, average };
}

/** One part of a month's bar, as the address names it: the month, then the group's key. */
export const trendPick = (month: string, group: string): string => `${month}:${group}`;

/** What a pick stands for in the chart shown, or null when a filter has taken it out. */
export function trendPart(
  data: TrendData,
  pick: string | undefined,
): { month: string; group: TrendGroup; value: number } | null {
  const month = pick?.slice(0, 7);
  const point = data.points.find((p) => p.month === month);
  const group = data.groups.find((g) => g.key === pick?.slice(8));
  const value = point && group ? (point.values[group.key] ?? 0) : 0;
  return point && group && value !== 0 ? { month: point.month, group, value } : null;
}

/** The items (reportItems, 'spending-by-category') behind a part of a bar: they add up to it. */
export const trendItems = (part: { month: string; group: TrendGroup }, items: readonly ReportItem[]): ReportItem[] =>
  items.filter((i) => i.month === part.month && i.group === part.group.key);

/** A percentage as the Net Worth report writes it: one decimal, grouped, with U+2212 for a fall. */
export function percentWords(pct: number, locale = 'en-US'): string {
  const abs = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    Math.abs(pct),
  );
  return `${pct < 0 ? '\u2212' : ''}${abs}%`;
}

/** One month of Net Worth: what is owned, what is owed (as a positive amount), the net, and the change from the month before. */
export interface NetWorthPoint {
  month: string;
  net: number;
  assets: number;
  /** Debts as a positive amount, as the report gives them. */
  debts: number;
  /** net minus the month before, rounded to the currency; 0 for the first month. */
  change: number;
  /** change as a percentage of the month before's net worth (its absolute value), or null when that was nil. */
  pct: number | null;
}

export interface NetWorthData {
  /** Oldest first, as the report's months are. */
  points: NetWorthPoint[];
  /** Latest month's net worth, assets and debts. */
  net: number;
  assets: number;
  debts: number;
  /** Latest net worth minus the first month's, and its percentage of the first month's absolute value (null when nil). */
  change: number;
  changePct: number | null;
}

/**
 * Net Worth's months as the chart, summary and table show them: the report's own net worth and its assets and debts,
 * the change from the month before, and the whole range's change. The figures are the report's; this only arranges them.
 */
export function netWorthData(report: Report, digits = 2): NetWorthData {
  const netRow = report.rows.find((r) => r.kind === 'total' && r.label === 'Net Worth');
  const months = report.months.map((month, i) => ({
    month,
    net: netRow?.values[i] ?? 0,
    assets: report.assets?.[i] ?? 0,
    debts: report.liabilities?.[i] ?? 0,
  }));
  const points = months.map((p, i): NetWorthPoint => {
    const prev = i > 0 ? months[i - 1].net : p.net;
    const change = i === 0 ? 0 : roundAmount(p.net - prev, digits);
    return { ...p, change, pct: i === 0 || prev === 0 ? null : (change / Math.abs(prev)) * 100 };
  });
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return { points: [], net: 0, assets: 0, debts: 0, change: 0, changePct: null };
  const change = roundAmount(last.net - first.net, digits);
  return {
    points,
    net: last.net,
    assets: last.assets,
    debts: last.debts,
    change,
    changePct: first.net === 0 ? null : (change / Math.abs(first.net)) * 100,
  };
}

/** A money axis: round tick steps covering the values and zero, about `intervals` steps across. */
export interface AxisScale {
  domain: [number, number];
  ticks: number[];
}

/**
 * A rounded axis for a chart: `intervals` steps (± one) chosen from 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 and 10 times a
 * power of ten, with the domain stretched to whole steps and always taking in zero. A nil range gives 0–1 with a single
 * tick at zero.
 */
export function niceAxis(values: number[], intervals = 8): AxisScale {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (lo === hi) return { domain: [0, 1], ticks: [0] };
  const raw = (hi - lo) / Math.max(1, intervals);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / magnitude;
  const nice = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x >= norm - 1e-12) ?? 10;
  const step = nice * magnitude;
  const low = Math.floor(lo / step + 1e-12) * step;
  const high = Math.ceil(hi / step - 1e-12) * step;
  const count = Math.max(1, Math.round((high - low) / step));
  const clean = (n: number) => Number(n.toPrecision(12));
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) ticks.push(clean(low + i * step));
  return { domain: [clean(low), clean(high)], ticks };
}

/** One month of Balance Over Time: the account's (or the grouped accounts') balance and its change from the month before. */
export interface BalancePoint {
  month: string;
  balance: number;
  /** balance minus the month before's, rounded to the currency; null for the first month shown. */
  change: number | null;
}

/** One line in the Balance Over Time chart. */
export interface BalanceSeries {
  /** Stable identity for colour and the chart's data key: the account's id, or "grouped". */
  key: string;
  name: string;
  /** Oldest first, as the report's months are. */
  points: BalancePoint[];
  /** The balance in the latest month shown, up to this month. */
  balance: number;
  /** That balance minus the first month's, rounded to the currency. */
  change: number;
}

export interface BalanceOverTimeData {
  /** Oldest first, as the report's months are. */
  months: string[];
  series: BalanceSeries[];
  /** The combined balance of the shown series in the latest month shown, up to this month. */
  balance: number;
  /** That combined balance minus the first month's, rounded to the currency. */
  change: number;
}

/**
 * Balance Over Time's accounts as the chart draws them: each account's month-end balance from the report's own rows
 * (engine/budget/reports/reports.ts), or their sum in one "Selected Accounts" line when grouped. The change on a point is from
 * the month before within the range; the first month has none. The figures are the report's; this only arranges them.
 * The headline balance and change stop at thisMonth when the range runs past it, so a future-dated transaction never
 * shows as money held today; the chart still draws every month in the range.
 */
export function balanceOverTimeData(
  report: Report,
  group = false,
  digits = 2,
  thisMonth?: string,
): BalanceOverTimeData {
  const months = report.months;
  // The month the headline reads: the last one up to thisMonth, or the first when the whole range is ahead of it.
  const past = thisMonth === undefined ? months.length : months.filter((m) => m <= thisMonth).length;
  const at = Math.max(0, past - 1);
  const accounts = report.rows.filter((r) => r.kind === 'line');
  const seriesOf = (key: string, name: string, values: number[]): BalanceSeries => {
    let prev: number | null = null;
    const points = months.map((month, i): BalancePoint => {
      const balance = roundAmount(values[i] ?? 0, digits);
      const change = prev === null ? null : roundAmount(balance - prev, digits);
      prev = balance;
      return { month, balance, change };
    });
    const first = points[0]?.balance ?? 0;
    const last = points[at]?.balance ?? 0;
    return { key, name, points, balance: last, change: roundAmount(last - first, digits) };
  };
  const used = new Set<string>();
  const series = group
    ? accounts.length
      ? [
          seriesOf(
            'grouped',
            'Selected Accounts',
            months.map((_, i) => accounts.reduce((sum, r) => roundAmount(sum + (r.values[i] ?? 0), digits), 0)),
          ),
        ]
      : []
    : accounts.map((r, i) => {
        let key = r.key ?? `account-${i}`;
        if (used.has(key)) key = `${key}-${i}`;
        used.add(key);
        return seriesOf(
          key,
          r.label || 'Account',
          months.map((_, k) => r.values[k] ?? 0),
        );
      });
  const balance = roundAmount(
    series.reduce((s, x) => s + x.balance, 0),
    digits,
  );
  const first = roundAmount(
    series.reduce((s, x) => s + (x.points[0]?.balance ?? 0), 0),
    digits,
  );
  return { months, series, balance, change: roundAmount(balance - first, digits) };
}
