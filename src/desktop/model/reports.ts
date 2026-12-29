// What the Reports page asks of its reports and how it draws them: the filter a report opens with, a selection's toggle,
// percentages in words and a chart's money axis. The figures charted are the engine's (engine/budget/charts).
import type { ReportChoices, ReportFilter } from '../../engine/budget/reports';

/** A report's filter as it opens: the months desktop offers first, every account (budget accounts for all but Net Worth), every category and payee. */
export function defaultFilter(choices: ReportChoices): ReportFilter {
  return { from: choices.from, to: choices.to, accounts: null, categories: null, payees: null };
}

/** The Spending report's selected row after a click: the same row again clears it, another row selects it, null unselects. */
export function toggleReportSelection(current: string | undefined, key: string | null): string | undefined {
  return key === null || current === key ? undefined : key;
}

/** A percentage as the Net Worth report writes it: one decimal, grouped, with U+2212 for a fall. */
export function percentWords(pct: number, locale = 'en-US'): string {
  const abs = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    Math.abs(pct),
  );
  return `${pct < 0 ? '\u2212' : ''}${abs}%`;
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
