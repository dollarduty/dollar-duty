// A new-YNAB category's target (its goal_* fields) as Dollar Duty keeps it (core/targets.ts). Only what YNAB is told
// by the person is kept; what it works out (under-funded, funded, left, percent) is worked out again here.
import { parseTarget, type Target } from '../core/targets';
import type { NynabCategory } from '../core/nynab-types';

/**
 * The day in a dated target's "Needed by Oct 15, 2027", which YNAB gives only in goal_target_month. The 1st is also what
 * it gives for a month with no day picked, so that says nothing. A weekly target's `day` is a weekday, not this.
 */
function dueDay(c: NynabCategory): number | null {
  if (c.goal_type !== 'NEED' || c.goal_cadence === 2) return null;
  const day = Number(c.goal_target_month?.slice(8, 10));
  return day > 1 ? day : null;
}

/** The category's target, or null when it has none. Amounts become money (milliunits / 1000), as budgeted amounts do. */
export function nynabTarget(c: NynabCategory): Target | null {
  if (!c.goal_type) return null;
  return parseTarget({
    type: c.goal_type,
    amount: (c.goal_target ?? 0) / 1000,
    cadence: c.goal_cadence ?? 0,
    cadenceFrequency: c.goal_cadence_frequency ?? 1,
    day: c.goal_day ?? dueDay(c),
    wholeAmount: c.goal_needs_whole_amount ?? true,
    targetMonth: c.goal_target_month ? c.goal_target_month.slice(0, 7) : null,
    created: c.goal_creation_month ?? null,
    snoozed: c.goal_snoozed_at ? c.goal_snoozed_at.slice(0, 7) : null,
  });
}
