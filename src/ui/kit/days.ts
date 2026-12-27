// A register's rows by day, as the YNAB app and Wallet list them: each day under its heading, "Today", "Yesterday", the
// weekday through the last week, then the date (with the year once it is another year's), and each month after the
// first under its name.

/** One day's rows, and the month it opens when it is the first day shown of a month other than the one before it. */
export type Day<T> = { date: string; items: T[]; month?: string };

/** `rows`, newest first, by day; the month is marked where it changes, and at the top unless it is `today`'s. */
export function byDay<T extends { date: string }>(rows: readonly T[], today: string): Day<T>[] {
  const out: Day<T>[] = [];
  let month = today.slice(0, 7);
  for (const r of rows) {
    const last = out.at(-1);
    if (last?.date === r.date) {
      last.items.push(r);
      continue;
    }
    const day: Day<T> = { date: r.date, items: [r] };
    if (r.date.slice(0, 7) !== month) day.month = month = r.date.slice(0, 7);
    out.push(day);
  }
  return out;
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** One formatter per locale and form: making one costs far more than using it, and a long list asks thousands of times. */
function format(locale: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale}|${JSON.stringify(options)}`;
  const known = formats.get(key);
  if (known) return known;
  const made = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  formats.set(key, made);
  return made;
}

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** The heading of the day `iso` seen on `today`, in the dates of `locale`. */
export function dayHeading(iso: string, today: string, locale: string): string {
  const ago = dayNumber(today) - dayNumber(iso);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  const at = new Date(dayNumber(iso) * 86_400_000);
  if (ago > 1 && ago < 7) return format(locale, { weekday: 'long' }).format(at);
  const year = iso.slice(0, 4) === today.slice(0, 4);
  return format(
    locale,
    year
      ? { weekday: 'short', month: 'short', day: 'numeric' }
      : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
  ).format(at);
}

/** `rows`, newest first, by month: each month a band over its rows, as Google Pay and Wallet list them, the current one too. */
export function byMonth<T extends { date: string }>(rows: readonly T[]): { month: string; items: T[] }[] {
  const out: { month: string; items: T[] }[] = [];
  for (const r of rows) {
    const month = r.date.slice(0, 7);
    const last = out.at(-1);
    if (last?.month === month) last.items.push(r);
    else out.push({ month, items: [r] });
  }
  return out;
}

/** A row's own date under its month's band: "Today", "Yesterday", else the day and month, the year being the band's. */
export function rowDay(iso: string, today: string, locale: string): string {
  const ago = today ? dayNumber(today) - dayNumber(iso) : Number.NaN;
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return format(locale, { month: 'short', day: 'numeric' }).format(new Date(dayNumber(iso) * 86_400_000));
}

/** A month's name over its days, with the year. */
export function monthHeading(month: string, locale: string): string {
  return format(locale, { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1)),
  );
}
