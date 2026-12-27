// The figures on the Reports tab's cards, as YNAB's iPhone app heads its Reflect tab: a month's spending split by its
// largest categories, income against spending, net worth and the age of money over the last few months. Read off the
// same months and reports the full reports use, so a card and the report it opens never disagree.
import type { Month } from '../model';
import type { Report, ReportRow } from './reports';

/** How many months each card's chart shows, the current one last, as Reflect's do. */
export const CARD_MONTHS = 4;

export interface Slice {
  id: string;
  name: string;
  spent: number;
}

export interface Breakdown {
  total: number;
  /** The largest categories, largest first. */
  top: Slice[];
  /** What the rest spent together; 0 when the top are all of it. */
  rest: number;
}

/**
 * A month's Spending By Category report as the card shows it: the report's own total (money back counted against it,
 * as the report counts it), its `count` largest categories apart, and what the rest spent together.
 */
export function spendingBreakdown(report: Report | null, count = 5): Breakdown {
  if (report?.kind !== 'spending-by-category') return { total: 0, top: [], rest: 0 };
  const total = report.rows.find((r) => r.kind === 'total')?.total ?? 0;
  const leaves = (rows: ReportRow[]): ReportRow[] =>
    rows.flatMap((r) => (r.children.length ? leaves(r.children) : r.kind === 'line' || r.kind === 'group' ? [r] : []));
  const all = leaves(report.rows)
    .filter((r) => r.total > 0)
    .map((r, i) => ({ id: r.key ?? `${r.master ?? ''}:${r.label}:${i}`, name: r.label, spent: r.total }))
    .sort((x, y) => y.spent - x.spent);
  const top = all.slice(0, count);
  const shown = top.reduce((s, c) => s + c.spent, 0);
  return { total, top, rest: Math.max(0, Math.round((total - shown) * 1e6) / 1e6) };
}

export interface MonthFlow {
  month: string;
  income: number;
  spending: number;
}

/** Income vs. Expense's Total Income and Total Expenses, a month at a time; the expenses as a positive amount. */
export function flows(report: Report | null): MonthFlow[] {
  if (report?.kind !== 'income-expense') return [];
  const income = report.rows.find((r) => r.kind === 'total' && r.label === 'Total Income');
  const expenses = report.rows.find((r) => r.kind === 'total' && r.label === 'Total Expenses');
  return report.months.map((month, i) => ({
    month,
    income: income?.values[i] ?? 0,
    spending: Math.abs(expenses?.values[i] ?? 0),
  }));
}

export interface MonthWorth {
  month: string;
  assets: number;
  /** Debts as a positive amount. */
  debts: number;
  net: number;
}

/** Net Worth's assets, debts and their difference, a month at a time. */
export function worth(report: Report | null): MonthWorth[] {
  if (report?.kind !== 'net-worth') return [];
  const net = report.rows.find((r) => r.kind === 'total' && r.label === 'Net Worth');
  return report.months.map((month, i) => ({
    month,
    assets: report.assets?.[i] ?? 0,
    debts: report.liabilities?.[i] ?? 0,
    net: net?.values[i] ?? (report.assets?.[i] ?? 0) - (report.liabilities?.[i] ?? 0),
  }));
}

/** The age of money at the end of each of the last `count` months up to `last`; null where there is too little to say. */
export function ages(months: Month[], last: string, count = CARD_MONTHS): { month: string; days: number | null }[] {
  return months
    .filter((m) => m.month <= last)
    .slice(-count)
    .map((m) => ({ month: m.month, days: m.ageOfMoney ?? null }));
}

/** The first of the last `count` months up to `last` ("2026-12" and 4 give "2026-09"). */
export function monthsBack(last: string, count = CARD_MONTHS): string {
  const [y, m] = last.split('-').map(Number);
  const back = y * 12 + (m - 1) - (count - 1);
  return `${Math.floor(back / 12)}-${String((back % 12) + 1).padStart(2, '0')}`;
}

/**
 * A round top for a chart's axis: the smallest 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten that is at least `most`, so its
 * label reads cleanly ("$5K", not "$4,731"). 0 stays 0.
 */
export function niceCeiling(most: number): number {
  if (!(most > 0)) return 0;
  const power = 10 ** Math.floor(Math.log10(most));
  for (const step of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (step * power >= most - 1e-9) return step * power;
  return 10 * power;
}
