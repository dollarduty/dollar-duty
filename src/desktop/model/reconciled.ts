// When an account was last reconciled, as YNAB words it under the account's name: "Reconciled 19 days ago". A detail
// about the account, not a balance, so it sits small under the name rather than beside Cleared + Uncleared = Working.

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** "Reconciled today", "… yesterday", "… 19 days ago" through a month, then "Reconciled <the date>" (`longDate`'s). */
export function reconciledLabel(iso: string, today: string, longDate: (iso: string) => string): string {
  const ago = dayNumber(today) - dayNumber(iso);
  if (ago === 0) return 'Reconciled today';
  if (ago === 1) return 'Reconciled yesterday';
  if (ago > 1 && ago <= 31) return `Reconciled ${ago} days ago`;
  return `Reconciled ${longDate(iso)}`;
}

/** This device's date, yyyy-mm-dd. */
export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
