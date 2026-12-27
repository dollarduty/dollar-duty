// The months the reports and the registers' Dates button choose between: the quick choices (This Month, Latest 3
// Months, This Year, Last Year, All Dates and the reports' longer spans), stepping a range and naming it. Plain
// functions, so the phone's screens (ui/sheets/entry/month-range.tsx) and the desktop's share them.
import { addMonths } from '../../core/math';
import type { MonthRange } from '../view';

export interface DatePreset extends MonthRange {
  label: string;
}

/**
 * A month's short name, the same on the phone and the desktop: "Sep", never "Sept". Some English locales
 * (en-GB, en-IN) give September four letters where every other month has three. It was the widest name in the desktop's
 * month strip, so every month's slot was a letter wider.
 */
export function shortMonthWord(name: string): string {
  return name.replace(/\bSept\b/, 'Sep');
}

/** A month as "Oct 2026", in `dates`, the budget's Intl locale for dates (Currency.dates). */
export function formatShortMonth(month: string, dates: string) {
  const [y, m] = month.split('-').map(Number);
  return shortMonthWord(
    new Intl.DateTimeFormat(dates, { month: 'short', year: 'numeric' }).format(new Date(y, m - 1, 1)),
  );
}

/** A month as "October 2026" (or just "October"), in `dates`. */
export function formatMonth(month: string, dates: string, withYear = true) {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(dates, withYear ? { month: 'long', year: 'numeric' } : { month: 'long' }).format(
    new Date(y, m - 1, 1),
  );
}

/** Every month from `range.from` to `range.to`. */
export function monthsOf(range: MonthRange): string[] {
  const out: string[] = [];
  for (let m = range.from; m <= range.to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** This Month, Latest 3 Months, This Year, Last Year and All Dates, each within `months`. */
export function datePresets(months: string[], today: string): DatePreset[] {
  const first = months[0];
  const last = months[months.length - 1];
  const clamp = (m: string) => (m < first ? first : m > last ? last : m);
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  const preset = (label: string, from: string, to: string) => ({ label, from: clamp(from), to: clamp(to) });
  return [
    preset('This Month', month, month),
    preset('Latest 3 Months', addMonths(month, -2), month),
    preset('This Year', `${year}-01`, `${year}-12`),
    preset('Last Year', `${year - 1}-01`, `${year - 1}-12`),
    preset('All Dates', first, last),
  ];
}

/**
 * The reports' quick choices, on the phone and the desktop alike: the registers' (above) and YNAB's Reflect's longer
 * spans, Latest 6 and 12 Months and Year to Date (January to this month), each within `months`.
 */
export function reportPresets(months: string[], today: string): DatePreset[] {
  const [thisMonth, latest3, thisYear, lastYear, all] = datePresets(months, today);
  const month = today.slice(0, 7);
  // Never after `to`, which is the last month there is when the data stops before the span begins.
  const within = (p: DatePreset): DatePreset => ({
    ...p,
    from: p.from < months[0] ? months[0] : p.from > p.to ? p.to : p.from,
  });
  return [
    thisMonth,
    latest3,
    within({ label: 'Latest 6 Months', from: addMonths(month, -5), to: thisMonth.to }),
    within({ label: 'Latest 12 Months', from: addMonths(month, -11), to: thisMonth.to }),
    within({ label: 'Year to Date', from: `${today.slice(0, 4)}-01`, to: thisMonth.to }),
    thisYear,
    lastYear,
    all,
  ];
}

/**
 * The same number of months just before (-1) or after (1) `range`, or null where the months run out: the reports'
 * previous and next buttons.
 */
export function stepRange(range: MonthRange, dir: -1 | 1, months: string[]): MonthRange | null {
  const n = monthsOf(range).length;
  const from = addMonths(range.from, dir * n);
  const to = addMonths(range.to, dir * n);
  return from < months[0] || to > months[months.length - 1] ? null : { from, to };
}

/** The preset the months match, if any: of two with the same months, the one they were picked by. */
export function presetOf(range: MonthRange & { label?: string }, presets: DatePreset[]): DatePreset | undefined {
  const same = presets.filter((p) => p.from === range.from && p.to === range.to);
  return same.find((p) => p.label === range.label) ?? same[0];
}

/** What the Dates row says: the preset the months match, else the months themselves. */
export function datesLabel(range: MonthRange & { label?: string }, presets: DatePreset[], dates: string): string {
  const match = presetOf(range, presets);
  if (match) return match.label;
  if (range.from === range.to) return formatShortMonth(range.from, dates);
  return `${formatShortMonth(range.from, dates)} to ${formatShortMonth(range.to, dates)}`;
}
