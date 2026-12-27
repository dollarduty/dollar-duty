// Scheduled transactions: when each falls, how often in a range, and the ids of those entered. The rules: docs/engine-spec/schedules.md.
import type { Entity } from './entity';
import { addMonths } from './months';

export const FREQUENCIES = [
  'Once',
  'Daily',
  'Weekly',
  'EveryOtherWeek',
  'TwiceAMonth',
  'Every4Weeks',
  'Monthly',
  'EveryOtherMonth',
  'Every3Months',
  'Every4Months',
  'TwiceAYear',
  'Yearly',
  'EveryOtherYear',
] as const;

export type Frequency = (typeof FREQUENCIES)[number];

export const isFrequency = (f: unknown): f is Frequency => (FREQUENCIES as readonly unknown[]).includes(f);

export const FREQUENCY_NAMES: Record<Frequency, string> = {
  Once: 'Once',
  Daily: 'Daily',
  Weekly: 'Weekly',
  EveryOtherWeek: 'Every other week',
  TwiceAMonth: 'Twice a month',
  Every4Weeks: 'Every 4 weeks',
  Monthly: 'Monthly',
  EveryOtherMonth: 'Every other month',
  Every3Months: 'Every 3 months',
  Every4Months: 'Every 4 months',
  TwiceAYear: 'Twice a year',
  Yearly: 'Yearly',
  EveryOtherYear: 'Every other year',
};

export interface Recurrence {
  date: string;
  frequency: Frequency;
  /** The first of the two days of a twice-a-month schedule. */
  startDay: number;
}

type Direction = 1 | -1;

/** The frequencies that move by a fixed step. */
const STEPS: Record<Exclude<Frequency, 'Once' | 'TwiceAMonth'>, { unit: keyof typeof MOVE; by: number }> = {
  Daily: { unit: 'days', by: 1 },
  Weekly: { unit: 'days', by: 7 },
  EveryOtherWeek: { unit: 'days', by: 14 },
  Every4Weeks: { unit: 'days', by: 28 },
  Monthly: { unit: 'months', by: 1 },
  EveryOtherMonth: { unit: 'months', by: 2 },
  Every3Months: { unit: 'months', by: 3 },
  Every4Months: { unit: 'months', by: 4 },
  TwiceAYear: { unit: 'months', by: 6 },
  Yearly: { unit: 'years', by: 1 },
  EveryOtherYear: { unit: 'years', by: 2 },
};

const MOVE = {
  days(date: string, n: number): string {
    const [y, m, d] = parts(date);
    return calendarDay(y, m, d + n);
  },
  months: (date: string, n: number): string => dayInMonth(addMonths(monthOf(date), n), dayOf(date)),
  // 29 February runs over into 1 March when the year has none.
  years(date: string, n: number): string {
    const [y, m, d] = parts(date);
    return calendarDay(y + n, m, d);
  },
};

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];
const monthOf = (date: string) => date.slice(0, 7);
const dayOf = (date: string) => Number(date.slice(8));

/** A day past either end of its month runs over into the next one or the one before. */
function calendarDay(year: number, month: number, day: number): string {
  // UTC, so that no time zone or clock change can shift the day.
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at.toISOString().slice(0, 10);
}

/** That day of the month, or the month's last day when it is shorter. */
function dayInMonth(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number);
  const last = dayOf(calendarDay(y, m + 1, 0));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

function twiceAMonthDates(month: string, startDay: number): { first: string; second: string } {
  const first = dayInMonth(month, Math.max(startDay, 1));
  return { first, second: dayInMonth(month, dayOf(first) + 15) };
}

function nextTwiceAMonth(date: string, startDay: number): string {
  const { first, second } = twiceAMonthDates(monthOf(date), startDay);
  // A damaged start day at the month's end leaves no room for a second date; staying put would never end.
  if (date === first && second > first) return second;
  return twiceAMonthDates(addMonths(monthOf(date), 1), startDay).first;
}

function previousTwiceAMonth(date: string, startDay: number): string {
  const { first } = twiceAMonthDates(monthOf(date), startDay);
  if (date !== first) return first;
  const before = addMonths(monthOf(date), -1);
  // YNAB 4 goes back to 31 December from January, whatever the start day.
  return before.endsWith('-12') ? `${before}-31` : twiceAMonthDates(before, startDay).second;
}

function move(frequency: Frequency, date: string, startDay: number, direction: Direction): string {
  if (frequency === 'Once') return date;
  if (frequency === 'TwiceAMonth') return (direction === 1 ? nextTwiceAMonth : previousTwiceAMonth)(date, startDay);
  const { unit, by } = STEPS[frequency];
  return MOVE[unit](date, by * direction);
}

export const nextOccurrence = (frequency: Frequency, date: string, startDay: number): string =>
  move(frequency, date, startDay, 1);

export const previousOccurrence = (frequency: Frequency, date: string, startDay: number): string =>
  move(frequency, date, startDay, -1);

/** The start day of a date and frequency newly chosen. */
export function startDayOf(frequency: Frequency, date: string): number {
  if (frequency !== 'TwiceAMonth') return 0;
  const day = dayOf(date);
  return day <= 15 ? day : day - 15;
}

/** The start day of a stored schedule: what is stored, unless the date shows it to be wrong. */
export function loadedStartDay(frequency: Frequency, date: string, stored: unknown): number {
  const kept = typeof stored === 'number' && Number.isFinite(stored) ? stored : 0;
  if (frequency !== 'TwiceAMonth') return kept;
  return fitsTwiceAMonth(date, kept) ? kept : startDayOf(frequency, date);
}

function fitsTwiceAMonth(date: string, startDay: number): boolean {
  if (!Number.isInteger(startDay) || startDay === 0) return false;
  const day = dayOf(date);
  // The end of February may stand for a second date that the month is too short for.
  const endOfFebruary = date.slice(5, 7) === '02' && (day === 28 || day === 29);
  return day === (day <= 15 ? startDay : startDay + 15) || (endOfFebruary && startDay >= 13);
}

/** The schedule an entity holds, or null when it can't be read. */
export function recurrenceOf(e: Entity): Recurrence | null {
  const { frequency, date } = e;
  if (!isFrequency(frequency) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { date, frequency, startDay: loadedStartDay(frequency, date, e.twiceAMonthStartDay) };
}

/** How many times a schedule falls from `start` to `end`, both included, dates before its own too. */
export function occurrencesInRange({ date, frequency, startDay }: Recurrence, start: string, end: string): number {
  if (date > end) return 0;
  if (frequency === 'Once') return date >= start ? 1 : 0;

  let at = date;
  if (at > start) {
    while (at > start) at = previousOccurrence(frequency, at, startDay);
    // Stepping forward again, not reusing the date stepped back from: at a month's end the two can differ.
    if (at !== start) at = nextOccurrence(frequency, at, startDay);
  } else {
    while (at < start) at = nextOccurrence(frequency, at, startDay);
  }

  let count = 0;
  for (; at <= end; at = nextOccurrence(frequency, at, startDay)) count++;
  return count;
}

/** The dates up to and including `today`, oldest first, and the first one after them. */
export function dueOccurrences(
  { date, frequency, startDay }: Recurrence,
  today: string,
): { dates: string[]; next: string | null } {
  if (frequency === 'Once') return date <= today ? { dates: [date], next: null } : { dates: [], next: date };
  const dates: string[] = [];
  let next = date;
  for (; next <= today; next = nextOccurrence(frequency, next, startDay)) dates.push(next);
  return { dates, next };
}

/** The schedule's own date and those after it: `count` of them, but always at least its own. */
export function upcoming({ date, frequency, startDay }: Recurrence, count: number): string[] {
  const dates = [date];
  if (frequency === 'Once') return dates;
  while (dates.length < count) dates.push(nextOccurrence(frequency, dates[dates.length - 1], startDay));
  return dates;
}

/** The id of the transaction entered for a date: the first one not taken. */
export function enteredId(scheduleId: string, date: string, taken: (id: string) => boolean): string {
  let n = 0;
  while (taken(`${scheduleId}_${date}_${n}`)) n++;
  return `${scheduleId}_${date}_${n}`;
}
