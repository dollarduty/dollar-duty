// A category's progress bar, which the phone's Budget list and the desktop's budget page both draw: in the engine so
// the two views draw the same bar from the same figures.
import type { Currency } from '../../core/currency';
import type { TargetProgress } from '../../core/targets';
import type { CategoryMonth } from '../model';

export interface Progress {
  /** 0 to 1: how much of what was there to spend has been spent. */
  fraction: number;
  /** Money spent this month; 0 when only refunds came in. */
  spent: number;
  /** What was there to spend: spent so far plus what is still available (budgeted plus carried over). */
  of: number;
  overspent: boolean;
  /** 0 to 1: how much of what was spent there was money for. Below 1 only when overspent; the rest is drawn red. */
  funded: number;
}

/**
 * The row's progress bar: spent ÷ (spent + available). Desktop shows no such bar, so it derives only from
 * numbers desktop does show: the month's activity and the category's available balance.
 */
export function progress([, activity, available]: CategoryMonth, currency: Currency): Progress {
  const spent = Math.max(0, -activity);
  const of = Math.max(0, available + spent);
  const overspent = currency.sign(available) < 0;
  const fraction = overspent ? 1 : currency.sign(of) > 0 ? Math.min(1, spent / of) : 0;
  const funded = !overspent ? 1 : currency.sign(spent) > 0 ? Math.min(1, of / spent) : 0;
  return { fraction, spent, of, overspent, funded };
}

/**
 * A category's bar as new YNAB draws it, read off app.ynab.com (test/budget/bar-parts.test.ts): its length is the money
 * the month has or is asked for, cut into what it is doing, in the bar's order:
 * - spent: what this month spent of what there was money for (striped);
 * - available: what is still there to spend (solid);
 * - over: spending past what there was money for (red, striped);
 * - needed: what the target still asks of this month (an empty stretch in the target's yellow, a hole to fill);
 * - later: what the target asks of later months, or of no month (a "by date" or "eventually" balance), as bare track.
 * Its tone colours the money: 'over' red, 'short' yellow while the target asks more of this month, else 'funded' green.
 * `week` marks a weekly target's `weeks` off along the bar, and `carried` what last month left under a target that asks
 * afresh each month. A refill in a month not begun counts nothing left over: that is `aside`, in words but not drawn. Where YNAB's bar leaves something out, this one doesn't: it
 * shows what a month still needs as a stretch of its own (YNAB's is bare track, like later months'), spending on a
 * balance with no date (YNAB's is empty) and money that came in as a refund (empty too).
 */
export interface BarParts {
  spent: number;
  available: number;
  over: number;
  needed: number;
  later: number;
  /** All of the above: the bar's whole length. 0 draws a bare track. */
  whole: number;
  tone: 'funded' | 'short' | 'over';
  week: number | null;
  weeks?: number;
  carried?: number;
  aside?: number;
}

export function barParts(
  [budgeted, activity, available]: CategoryMonth,
  target: TargetProgress | undefined,
  currency: Currency,
): BarParts {
  const outflow = Math.max(0, -activity);
  const t = target && target.state !== 'snoozed' ? target : undefined;
  if (currency.sign(available) < 0) {
    const over = -available;
    const spent = Math.max(0, outflow - over);
    return { spent, available: 0, over, needed: 0, later: 0, whole: spent + over, tone: 'over', week: null };
  }
  const needed = t?.state === 'underfunded' ? t.underfunded : 0;
  const later = t && t.due !== 'month' ? Math.max(0, t.left - needed) : 0;
  const short = currency.sign(needed) > 0;
  const aside = t?.anew && short ? Math.max(0, available - Math.max(0, t.funded)) : 0;
  const whole = outflow + available - aside + needed + later;
  const carried = t?.afresh ? Math.max(0, available - budgeted - activity) : 0;
  return {
    spent: outflow,
    available: available - aside,
    over: 0,
    needed,
    later,
    whole,
    tone: short ? 'short' : 'funded',
    // Counted anew, the month's weeks share the bar evenly, whatever was left over (YNAB's January Transportation: five alike).
    week: t?.week ? (t.anew && t.weeks ? whole / t.weeks : t.week) : null,
    ...(t?.weeks !== undefined && { weeks: t.weeks }),
    ...(currency.sign(carried) > 0 && { carried }),
    ...(currency.sign(aside) > 0 && { aside }),
  };
}
