// Net Worth's figures: each month's, and the change from the month before and over the range.
import { roundAmount } from '../../core/currency';
import type { Report } from '../reports';
import { totalRow } from './total-row';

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
  const netRow = totalRow(report, 'Net Worth');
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
