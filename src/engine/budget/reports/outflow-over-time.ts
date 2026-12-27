// Outflow Over Time's arithmetic: one line per month, day of month along the x-axis, daily or cumulative, and an
// optional average of the last N whole months. After Toolkit for YNAB's Outflow Over Time (MIT; its pages/outflow-over-time
// utils.ts groups net outflow by month and day and adds the running sum), with Actual's Spending Analysis's average of
// last-N-months line in mind. Read-only: takes the spending report's own items (engine/budget/reports/reports.ts reportItems)
// and returns only the numbers for drawing; nothing here reads the budget or changes a figure.
import { roundAmount } from '../../core/currency';
import { addMonths } from '../../core/math';

/** Days on the x-axis: Toolkit draws 1–31; months without a day simply have no point there. */
export const OUTFLOW_DAYS = 31;

/** The part of a ReportItem this needs: money out is positive, a refund negative, as the spending reports count it. */
export interface OutflowItem {
  date: string;
  month: string;
  amount: number;
}

export interface OutflowPoint {
  day: number;
  value: number;
}

export interface OutflowLine {
  month: string;
  /** Net outflow over the month (money out less money back). */
  total: number;
  /** The line's colour, 1–12: its place among the lines, oldest first, so the same month of two years gets two colours.
   * Only a range with more than twelve months of data repeats one. */
  slot: number;
  /** Day-of-month points to draw: transaction days when daily, each elapsed day when cumulative. */
  days: OutflowPoint[];
}

export interface OutflowAverage {
  /** The whole months averaged, oldest first. */
  months: string[];
  /** One point for every day 1–31: zero-spend days are part of the average. */
  days: OutflowPoint[];
}

export interface OutflowSeries {
  /** Months in the chosen range that have transactions, oldest first. */
  lines: OutflowLine[];
  /** Calendar months in the chosen range. */
  monthCount: number;
  /** Outflow over the chosen range. */
  total: number;
  /** Average outflow a month over the range's months that have begun and the budget has data for: from the later of
   * `from` and the first month with data, up to the earlier of `to` and this month. Months still ahead don't dilute it. */
  averageMonth: number;
  /** The average line, or null when there is nothing to average. */
  average: OutflowAverage | null;
}

export interface OutflowOptions {
  /** The chosen range, yyyy-mm each. */
  from: string;
  to: string;
  /** yyyy-mm-dd: stops this month's cumulative line at today (or a later transaction). */
  today: string;
  /** The first month with any data in the budget: months before it are left out of the average. */
  firstData: string | null;
  cumulative: boolean;
  /** Whole months before this month to average; 0 for none. */
  averageMonths: number;
  digits?: number;
}

const daysInMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Each month from `from` to `to`, oldest first. */
function monthsIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Net outflow each day of `month`, only days with transactions, rounded to the currency. */
function dailyTotals(items: readonly OutflowItem[], month: string, digits: number): Map<number, number> {
  const sums = new Map<number, number>();
  for (const item of items) {
    if (item.month !== month) continue;
    const day = Number(item.date.slice(8, 10));
    sums.set(day, (sums.get(day) ?? 0) + item.amount);
  }
  const out = new Map<number, number>();
  for (const [day, value] of sums) out.set(day, roundAmount(value, digits));
  return out;
}

/**
 * The chart's lines and average: months in `from`..`to` with transactions as lines, and the average of the whole
 * months before this month (clipped at the budget's first month) when `averageMonths` is 1–12. Daily lines keep only
 * the days with transactions, as Toolkit's do; cumulative lines run through every elapsed day up to today for this
 * month and through the month's last day for months already over.
 */
export function outflowOverTime(items: readonly OutflowItem[], options: OutflowOptions): OutflowSeries {
  const digits = options.digits ?? 2;
  const todayMonth = options.today.slice(0, 7);
  const todayDay = Number(options.today.slice(8, 10));
  const showAverage = Math.max(0, Math.min(12, Math.floor(options.averageMonths)));
  /** The months the average needs, before today's month. */
  const averageMonths: string[] = [];
  if (showAverage > 0) {
    for (let i = showAverage; i >= 1; i--) {
      const m = addMonths(todayMonth, -i);
      if (!options.firstData || m >= options.firstData) averageMonths.push(m);
    }
  }
  const needed = new Set([...monthsIn(options.from, options.to), ...averageMonths]);
  const itemsByMonth = new Map<string, OutflowItem[]>();
  for (const item of items) {
    if (!needed.has(item.month)) continue;
    const list = itemsByMonth.get(item.month);
    if (list) list.push(item);
    else itemsByMonth.set(item.month, [item]);
  }

  const months = monthsIn(options.from, options.to);
  const lines: OutflowLine[] = [];
  for (const month of months) {
    const monthItems = itemsByMonth.get(month) ?? [];
    if (monthItems.length === 0) continue;
    const slot = (lines.length % 12) + 1;
    const daily = dailyTotals(monthItems, month, digits);
    const total = roundAmount(
      [...daily.values()].reduce((sum, value) => sum + value, 0),
      digits,
    );
    if (options.cumulative) {
      const last = Math.max(...daily.keys());
      const endDay = month === todayMonth ? Math.min(daysInMonth(month), Math.max(todayDay, last)) : daysInMonth(month);
      const days: OutflowPoint[] = [];
      let running = 0;
      for (let day = 1; day <= endDay; day++) {
        running = roundAmount(running + (daily.get(day) ?? 0), digits);
        days.push({ day, value: running });
      }
      lines.push({ month, total, slot, days });
    } else {
      const days = [...daily.entries()].sort(([a], [b]) => a - b).map(([day, value]) => ({ day, value }));
      lines.push({ month, total, slot, days });
    }
  }

  let average: OutflowAverage | null = null;
  if (averageMonths.length > 0) {
    // Daily: each day is averaged over the months that have it, so February adds no zero to the 30th's average.
    // Cumulative: a short month's end total carries through to the 31st, as it is still that month's outflow so far.
    const sums = Array<number>(OUTFLOW_DAYS).fill(0);
    const counts = Array<number>(OUTFLOW_DAYS).fill(0);
    for (const month of averageMonths) {
      const daily = dailyTotals(itemsByMonth.get(month) ?? [], month, digits);
      const days = options.cumulative ? OUTFLOW_DAYS : daysInMonth(month);
      let running = 0;
      for (let day = 1; day <= days; day++) {
        running = roundAmount(running + (daily.get(day) ?? 0), digits);
        sums[day - 1] += options.cumulative ? running : (daily.get(day) ?? 0);
        counts[day - 1] += 1;
      }
    }
    average = {
      months: averageMonths,
      days: sums.map((sum, i) => ({ day: i + 1, value: roundAmount(sum / Math.max(counts[i], 1), digits) })),
    };
  }

  const total = roundAmount(
    lines.reduce((sum, line) => sum + line.total, 0),
    digits,
  );
  const monthCount = months.length;
  // The months the monthly average divides by: begun (up to this month) and with budget data (from its first month).
  const averaged = months.filter((m) => m <= todayMonth && (!options.firstData || m >= options.firstData)).length;
  return {
    lines,
    monthCount,
    total,
    averageMonth: averaged > 0 ? roundAmount(total / averaged, digits) : 0,
    average,
  };
}
