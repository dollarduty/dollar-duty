// Dates as both views word them.

/** "Today at 2:05 PM", "Yesterday at 9:12 AM", or "Mar 3, 2026 at 6:40 PM": when a backup was made, in local time. */
export function versionLabel(at: Date, now = new Date()): string {
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = new Date(now);
  if (day.toDateString() === at.toDateString()) return `Today at ${time}`;
  day.setDate(day.getDate() - 1);
  if (day.toDateString() === at.toDateString()) return `Yesterday at ${time}`;
  return `${at.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${time}`;
}

/** "November 2026": the month of "2026-11" or "2026-11-05", in the budget's date locale. */
export function monthAndYear(month: string, dates: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(dates, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(y, m - 1, 1),
  );
}
