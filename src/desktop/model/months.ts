// Month names as the desktop's headers show them, in the budget's date locale.
import { dayKey, dayPlaceholder, numericDate, typedDay } from '../../engine/edit';
import { datePresets, monthsOf, presetOf, shortMonthWord } from '../../engine/budget/reports';

export { dayKey, dayPlaceholder, numericDate, typedDay };

/** "November 2026", or "November" without the year. */
export function monthName(month: string, dates: string, withYear = true): string {
  const [y, m] = month.split('-').map(Number);
  return monthFormat(dates, withYear).format(Date.UTC(y, m - 1, 1));
}

/**
 * One Intl.DateTimeFormat per locale and options, kept: every figure's label asks for a month's name, and making a
 * formatter on each call cost ~40ms an edit on a real budget (audit P1-2).
 */
const formats = new Map<string, Intl.DateTimeFormat>();
export function dateFormat(dates: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${dates}|${JSON.stringify(options)}`;
  let f = formats.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(dates, options);
    formats.set(k, f);
  }
  return f;
}
const monthFormat = (dates: string, withYear: boolean) =>
  dateFormat(dates, { month: 'long', ...(withYear && { year: 'numeric' }), timeZone: 'UTC' });

/** "Nov" */
export function shortMonthName(month: string, dates: string): string {
  const [y, m] = month.split('-').map(Number);
  return shortMonthWord(dateFormat(dates, { month: 'short', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, 1)));
}

/** "J": the month's narrowest name, for the month strip where twelve short names don't fit. */
export function narrowMonthName(month: string, dates: string): string {
  const [y, m] = month.split('-').map(Number);
  return dateFormat(dates, { month: 'narrow', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, 1));
}

/** The month a day is in: "2026-11-05" → "2026-11". */
export const monthOf = (day: string): string => day.slice(0, 7);

/** Every month from `from` to `to`, newest first, as the register's date filter lists them: "2026-11", "2026-10", … */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = to.split('-').map(Number);
  while (out.length < 1200) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month < from) break;
    out.push(month);
    m -= 1;
    if (m === 0) [y, m] = [y - 1, 12];
  }
  return out;
}

/**
 * A register's quick choices of dates, each within its months (`bounds`), and the name of the one `range` matches, if
 * any. No range is All Dates.
 */
export function quickDates(
  bounds: { from: string; to: string },
  range: { from: string; to: string } | null,
  today: string,
) {
  const presets = datePresets(monthsOf(bounds), today);
  return { presets, chosen: range ? (presetOf(range, presets)?.label ?? null) : 'All Dates' };
}

/** What a register's From and To offer:its months (`bounds`), widened to hold a `range` outside them, each named. */
export function monthOptions(
  bounds: { from: string; to: string },
  range: { from: string; to: string },
  dates: string,
): (readonly [string, string])[] {
  const from = range.from < bounds.from ? range.from : bounds.from;
  const to = range.to > bounds.to ? range.to : bounds.to;
  return monthsBetween(from, to).map((m) => [m, monthName(m, dates)] as const);
}
