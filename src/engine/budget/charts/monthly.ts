// The plain charts' figures: spending by category or payee ranks the period's totals (the largest few, the rest as
// Other); spending, net worth, and income and expense go month by month. The numbers are the report's own rows.
import type { Currency } from '../../core/currency';
import type { Report, ReportKind, ReportRow } from '../reports';
import { addUp } from '../totals';
import { totalRow } from './total-row';

/**
 * The rows the report's TOTAL adds up: its lines, and any group written as one row with nothing under it (Spending By
 * Category's Uncategorized Transactions and Hidden Categories), so the bars always add up to the TOTAL.
 */
const lines = (rows: ReportRow[]): ReportRow[] =>
  rows.flatMap((r) => (r.kind === 'line' || (r.kind === 'group' && r.children.length === 0) ? [r] : lines(r.children)));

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
  const other = addUp(
    all.slice(n).map((r) => r.amount),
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
