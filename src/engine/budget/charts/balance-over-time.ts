// Balance Over Time's figures: each account's month-end balance, or their sum, and its change.
import { roundAmount } from '../../core/currency';
import type { Report } from '../reports';
import { addUp } from '../totals';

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
  const balance = addUp(
    series.map((s) => s.balance),
    digits,
  );
  const first = addUp(
    series.map((s) => s.points[0]?.balance ?? 0),
    digits,
  );
  return { months, series, balance, change: roundAmount(balance - first, digits) };
}
