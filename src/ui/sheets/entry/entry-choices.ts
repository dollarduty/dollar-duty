// The New Transaction sheet's own choice, kept on this phone: the date of the last transaction entered here, so the next
// one opens on it while a batch is being entered (a pile of receipts from one day). Once no transaction has been saved
// for a while (AWAY_MS, the same "a while" as Open to New Transaction), a new one opens on today again, so a stale date
// is never offered as if it were current. The settings store keeps it under the sheet's name and knows nothing of what it
// means. Nothing here is written to the budget.

import { AWAY_MS } from './open-to-entry';

/** What the sheet keeps: the date of the last new transaction saved here, as YYYY-MM-DD, or '' before any is; and when
 * it was saved (ms), or 0 when unknown (kept before the time was). */
export interface EntryChoices {
  lastDate: string;
  savedAt: number;
}

/** The name the sheet's choices are kept under, and what they are before anything is chosen. */
export const ENTRY_CHOICES = {
  name: 'entry',
  defaults: { lastDate: '', savedAt: 0 } as EntryChoices,
};

/**
 * The date a new transaction opens on: the remembered one when it is a real calendar date saved less than AWAY_MS
 * before `now`, else `today`. A value the store gives back that is not one (hand-edited, or left by something else, or
 * with no save time) is not trusted, so it never reaches the form.
 */
export function rememberedDate(saved: EntryChoices, today: string, now: number): string {
  const d = saved.lastDate;
  const at = saved.savedAt;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || now - at < 0 || now - at >= AWAY_MS) return today;
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return today;
  const [y, m, day] = d.split('-').map(Number);
  const real = new Date(Date.UTC(y, m - 1, day));
  return real.getUTCFullYear() === y && real.getUTCMonth() === m - 1 && real.getUTCDate() === day ? d : today;
}
