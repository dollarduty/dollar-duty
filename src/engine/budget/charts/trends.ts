// Spending Trends' figures: each month's spending stacked by group, and how far it is from the average.
import { roundAmount } from '../../core/currency';
import type { Report, ReportItem } from '../reports';
import { totalRow } from './total-row';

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
