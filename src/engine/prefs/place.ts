// Where the person was, carried from one view to the other, so switching keeps their place: the
// budget's month, the account open, or the page. The views name their pages differently, so the place is in neither's
// words: Budget (with its month), Activity (the phone's tab; the desktop's All accounts register), one account, and
// Reports. It travels in the address as ?at=…&month=…&account=…, and the page it lands on takes it off at once
// (takePlace), so it never stays in the address, a bookmark or a reload.

export type Place =
  | { page: 'budget'; month?: string }
  | { page: 'activity' }
  | { page: 'accounts'; account?: string }
  | { page: 'reports' };

const AT = 'at';
const MONTH = 'month';
const ACCOUNT = 'account';
const IS_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `href` with `place` added to its query, after what it has (?demo=local stays). The budget with no month is where both views open anyway: nothing is added. */
export function withPlace(href: string, place: Place): string {
  if (place.page === 'budget' && !place.month) return href;
  const q = new URLSearchParams();
  q.set(AT, place.page);
  if (place.page === 'budget' && place.month) q.set(MONTH, place.month);
  if (place.page === 'accounts' && place.account) q.set(ACCOUNT, place.account);
  return `${href}${href.includes('?') ? '&' : '?'}${q}`;
}

/**
 * The place an address's query carries, and the query without it ('' when nothing is left); a query with none comes
 * back as it was. A place it cannot read (an unknown page) is null, and is taken off all the same; a month that is no
 * month is left out.
 */
export function takePlace(search: string): { place: Place | null; search: string } {
  const q = new URLSearchParams(search);
  if (![AT, MONTH, ACCOUNT].some((key) => q.has(key))) return { place: null, search };
  const at = q.get(AT);
  const month = q.get(MONTH) ?? '';
  const account = q.get(ACCOUNT) ?? '';
  // The rest as it was written (?demo stays ?demo, not ?demo=).
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter((pair) => pair && ![AT, MONTH, ACCOUNT].includes(decodeURIComponent(pair.split('=')[0])));
  const rest = kept.length ? `?${kept.join('&')}` : '';
  if (at === 'budget')
    return { place: IS_MONTH.test(month) ? { page: 'budget', month } : { page: 'budget' }, search: rest };
  if (at === 'accounts') return { place: account ? { page: 'accounts', account } : { page: 'accounts' }, search: rest };
  if (at === 'activity' || at === 'reports') return { place: { page: at }, search: rest };
  return { place: null, search: rest };
}
