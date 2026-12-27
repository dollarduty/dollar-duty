// Days as the desktop's date fields write and read them, in the budget's date locale.
import { readDateTag } from '../core/desktop-locales';
import { isDay } from './transaction';

type Part = 'd' | 'm' | 'y';

/** The order and separator `dates` writes a numeric day in: its own format where a Currency's `dates` names one ("-x-dmy-dot"), else its locale's. */
function dayFormat(dates: string): { order: Part[]; sep: string } {
  const own = readDateTag(dates);
  if (own) return { order: [...own.order] as Part[], sep: own.sep };
  const parts = new Intl.DateTimeFormat(dates.replace('_', '-'), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  }).formatToParts(Date.UTC(2026, 10, 22));
  const order = parts.flatMap((p): Part[] =>
    p.type === 'day' ? ['d'] : p.type === 'month' ? ['m'] : p.type === 'year' ? ['y'] : [],
  );
  return { order, sep: parts.find((p) => p.type === 'literal')?.value.trim() || '/' };
}

/** A day in the budget's date format: "11/05/2026" for November 5 in the US, "05.11.2026" in Germany. */
export function numericDate(day: string, dates: string): string {
  const [y, m, d] = day.split('-');
  const { order, sep } = dayFormat(dates);
  return order.map((k) => ({ y, m, d })[k]).join(sep);
}

/** The day parts in the order the budget writes them: ["m", "d", "y"] in the US, ["d", "m", "y"] in Britain. */
const dayOrder = (dates: string): Part[] => dayFormat(dates).order;

/** The day as the budget writes it, as a placeholder: "mm/dd/yyyy" in the US, "dd/mm/yyyy" in Britain. */
export function dayPlaceholder(dates: string): string {
  const { order, sep } = dayFormat(dates);
  return order.map((k) => ({ d: 'dd', m: 'mm', y: 'yyyy' })[k]).join(sep);
}

/**
 * A day typed into a date field, read in the budget's date locale, the way `numericDate` writes it: "11/05/2026" is
 * November 5 in en-US and May 11 in en-GB. An ISO day is taken as it is. Returns null for text that isn't a real day,
 * so the field stays open rather than saving a wrong date.
 */
export function typedDay(text: string, dates: string): string | null {
  const t = text.trim();
  if (isDay(t)) return t;
  const parts = t.split(/[/.\-\s]+/);
  if (parts.length !== 3 || !parts.every((p) => /^\d+$/.test(p))) return null;
  const order = dayOrder(dates);
  const by = Object.fromEntries(order.map((k, i) => [k, parts[i]])) as Record<'d' | 'm' | 'y', string>;
  if (by.y.length !== 4 && by.y.length !== 2) return null;
  const year = by.y.length === 2 ? `20${by.y}` : by.y;
  const iso = `${year}-${by.m.padStart(2, '0')}-${by.d.padStart(2, '0')}`;
  return isDay(iso) ? iso : null;
}

/** The day a date-field key moves to from `day`, as YNAB 4's CustomDateField.keyDownHandler has them, or null for a key it types. */
function dayFor(key: string, dates: string, day: string, today: string): string | null {
  const [y, m, d] = day.split('-').map(Number);
  const at = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  const sep = dayPlaceholder(dates);
  // T and . today; Up + = a day on; Down - a day back; m and M (or H) the month's first and last day; y and Y (or R) the
  // year's. A key the locale writes days with (. or -) types itself.
  if (key === 't' || key === 'T' || (key === '.' && !sep.includes('.'))) return today;
  if (key === 'ArrowUp' || key === '+' || key === '=') return at(y, m, d + 1);
  if (key === 'ArrowDown' || (key === '-' && !sep.includes('-'))) return at(y, m, d - 1);
  if (key === 'm') return at(y, m, 1);
  if (key === 'M' || key === 'h' || key === 'H') return at(y, m + 1, 0);
  if (key === 'y') return at(y, 1, 1);
  if (key === 'Y' || key === 'r' || key === 'R') return at(y, 12, 31);
  return null;
}

/**
 * A date field's text after a key YNAB 4's date field reads (T today, Up and Down a day, m/M the month's ends, y/Y the
 * year's), shown in the budget's date locale; it works from `today` when the field is empty. Null for a key that types,
 * and for text that isn't a day yet, which the key leaves alone.
 */
export function dayKey(key: string, text: string, dates: string, today: string): string | null {
  const day = text.trim() ? typedDay(text, dates) : today;
  if (!dayFor(key, dates, today, today)) return null;
  if (!day) return key === 't' || key === 'T' || key === '.' ? numericDate(today, dates) : text;
  return numericDate(dayFor(key, dates, day, today) as string, dates);
}
