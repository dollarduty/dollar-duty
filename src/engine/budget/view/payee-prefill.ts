// The payee a new transaction most likely has, suggested from the person's own recent transactions, so the phone can
// open with it filled in (and its usual category, through the category guess). Nothing is written: the entry form
// only uses the suggestion, and saving it writes the transaction as any save does.
import {
  isTransferPayee,
  MANUAL_ADJUSTMENT_PAYEE,
  RECONCILE_ADJUSTMENT_PAYEE,
  STARTING_BALANCE_PAYEE,
} from '../../core/schema';
import type { PayeeSuggestion, Transaction } from '../model';

/** Uses older than this many days do not count. */
const WINDOW_DAYS = 90;
/** A use's weight halves every 30 days: 0.5^(daysAgo / 30). */
const HALF_LIFE_DAYS = 30;
/** A use on the same weekday as today counts twice. */
const SAME_WEEKDAY_BOOST = 2;
/** Fewest uses in the window before a payee is suggested. */
const MIN_USES = 3;
const DAY = 86_400_000;
/** The payees desktop makes for balances, which say nothing about the person's usual spending. */
const SKIPPED_PAYEES = new Set([STARTING_BALANCE_PAYEE, RECONCILE_ADJUSTMENT_PAYEE, MANUAL_ADJUSTMENT_PAYEE]);

/** A date's whole days since 1970-01-01, or null when it isn't yyyy-mm-dd. */
function dayOf(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.round(ms / DAY);
}

/** 0 for Sunday through 6 for Saturday, as desktop's calendar reads it. */
const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;
const isoDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/** Whether a name is a transfer's: spaces aside, "Transfer:" in any case. */
const isTransferName = (name: string) => name.replace(/ /g, '').toLowerCase().startsWith('transfer:');

/**
 * The payee most likely wanted for a new transaction on `today`, from `transactions` (the person's entered
 * transactions, not schedules): over the last 90 days, the sum of 0.5^(daysAgo / 30) per use, doubled on the same
 * weekday as today. Highest score wins, ties to the most recent; a payee needs at least 3 uses. Transfers,
 * Starting Balance and reconciliation adjustments, and payees used only for income are ignored.
 */
export function guessPayee(transactions: readonly Transaction[], today: string): PayeeSuggestion | null {
  const todayDay = dayOf(today);
  if (todayDay === null) return null;
  const todayWeekday = weekdayOf(todayDay);
  // The window is daysAgo 0 through 89: dates before today's 89th day back are outside it.
  const cutoff = isoDay(todayDay - (WINDOW_DAYS - 1));
  type Candidate = { id: string; name: string; score: number; uses: number; latest: number; outflow: boolean };
  const candidates = new Map<string, Candidate>();
  for (const t of transactions) {
    if (!t.payeeId || !t.payee.trim()) continue;
    // ISO dates sort by day, so old rows are ruled out before parsing them.
    if (typeof t.date !== 'string' || t.date < cutoff || t.date > today) continue;
    if (t.transferAccountId || isTransferPayee(t.payeeId) || isTransferName(t.payee)) continue;
    if (SKIPPED_PAYEES.has(t.payee.trim())) continue;
    const day = dayOf(t.date);
    if (day === null) continue;
    const daysAgo = todayDay - day;
    if (daysAgo < 0 || daysAgo >= WINDOW_DAYS) continue;
    const weight = 0.5 ** (daysAgo / HALF_LIFE_DAYS) * (weekdayOf(day) === todayWeekday ? SAME_WEEKDAY_BOOST : 1);
    const found = candidates.get(t.payeeId);
    const c = found ?? { id: t.payeeId, name: t.payee, score: 0, uses: 0, latest: day, outflow: false };
    if (!found) candidates.set(t.payeeId, c);
    c.score += weight;
    c.uses += 1;
    if (day > c.latest) {
      c.latest = day;
      c.name = t.payee;
    }
    if (t.amount < 0) c.outflow = true;
  }
  let best: Candidate | null = null;
  for (const c of candidates.values()) {
    if (c.uses < MIN_USES || !c.outflow) continue;
    if (
      !best ||
      c.score > best.score ||
      (c.score === best.score && (c.latest > best.latest || (c.latest === best.latest && c.name < best.name)))
    )
      best = c;
  }
  return best ? { id: best.id, name: best.name } : null;
}
