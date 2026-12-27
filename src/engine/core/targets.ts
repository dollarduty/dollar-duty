// New YNAB's targets: what a category's target asks of a month, and how far the month has got. Worked out the way new
// YNAB does, checked month by month against YNAB's own figures for its example plan (test/budget/targets.test.ts).
// Targets are kept beside the budget (sync/entries-file.ts), never in YNAB 4's files, and change no money figure: they
// read a month's budgeted, activity and available, on whichever rules the budget follows.
//
// Kinds, as YNAB's API names them:
// - NEED: "Needed for spending", every week, month, N months or year, or once by a date. "Set aside another" (wholeAmount)
//   asks for the whole amount each time, whatever is left over; "Refill up to" asks only for what the balance is short of.
// - MF: "Monthly savings builder", the amount assigned each month.
// - TB: "Target balance", no date: nothing asked of any month, the balance measured against the amount.
// - TBD: "Target balance by date": what the balance is short of, spread over the months left.
//   On a card's payment category, one of no amount is "Pay off balance by date": what the card owes is the amount.
// - DEBT: a loan's monthly payment, paired with its category: asked of every month as MF is, whatever was paid.

import { addMonths } from './months';

export const TARGET_TYPES = ['NEED', 'MF', 'TB', 'TBD', 'DEBT'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export interface Target {
  type: TargetType;
  /** Money, as budgeted amounts are kept (not the currency's units). */
  amount: number;
  /** As YNAB's goal_cadence: 0 none, 1 monthly, 2 weekly, 13 yearly (times cadenceFrequency); 3–12 every 2–11 months, 14 every 2 years. */
  cadence: number;
  cadenceFrequency: number;
  /** A weekly target's weekday (0 Sunday … 6 Saturday), or the day of the month it is due. */
  day: number | null;
  /** "Set aside another" (true) or "Refill up to" (false). */
  wholeAmount: boolean;
  /** yyyy-mm: when it is (first) due. */
  targetMonth: string | null;
  /** yyyy-mm-dd: when it was made; nothing is asked of months before. */
  created: string | null;
  /** yyyy-mm: a month it is snoozed for. */
  snoozed: string | null;
  /**
   * Imported from a credit card's payment category. That category is the card's Pre-YNAB Debt one, which on YNAB 4's rules
   * holds the old debt instead, so there the target is kept but not in effect (budget/plan/targets.ts).
   */
  cardPayment?: true;
}

/** A category's figures for a month, in the currency's units. */
export interface MonthFigures {
  budgeted: number;
  activity: number;
  available: number;
}

export type TargetState = 'funded' | 'underfunded' | 'overfunded' | 'snoozed';

export interface TargetProgress {
  /** What the month is asked to budget: what is left over, and what came before, taken off. */
  need: number;
  /**
   * The month's "Needed this month" as new YNAB's Target card and month total say it: a weekly or monthly refill's whole
   * amount, whatever is left over (which counts as funded instead); any other target's `need`. A weekly one counts every
   * week of the month, the month it was made in too (DD Eval: $140.00 for a $35.00 one made on December 21st).
   */
  asks: number;
  /**
   * What Reduce Overfunding takes back: a refill's or balance's money beyond its amount, any other target's assigned
   * beyond what the month asked; never more than Available, as money spent can't be taken back. It can be more than the
   * month assigned. 0 when it holds no more than it needs.
   */
  over: number;
  /** A balance target's amount, or what the card owes for a payoff: what Available is measured against. */
  balance?: number;
  /** What the month still has to budget to meet it (YNAB's goal_under_funded), snoozed or not: only an 'underfunded' state asks for it. */
  underfunded: number;
  /** What counts towards the target so far (goal_overall_funded). */
  funded: number;
  /** What is still to go before the target is met (goal_overall_left). */
  left: number;
  /** 0–100, rounded down (goal_percentage_complete). */
  percent: number;
  state: TargetState;
  /**
   * When what the month is asked for is due, as new YNAB's row says it: 'month' this month (by `day`, or "this month"
   * when null), 'later' a later month (what's asked now keeps it on track), 'eventually' never (a balance with no date).
   */
  due: 'month' | 'later' | 'eventually';
  /** The day of the month it is due by, when `due` is 'month' and it has one. */
  day: number | null;
  /** "Refill up to" in a month not begun: what is left over isn't counted, so nothing counts until it is assigned (TargetContext). */
  anew?: true;
  /** "Pay off balance by date" on a card's payment category: it asks for the card's debt a month at a time, not all at once. */
  payoff?: true;
  /** A weekly target's amount for one week, which a row's bar marks off week by week; null for any other target. */
  week?: number | null;
  /** How many of those weeks the month asks for. */
  weeks?: number;
  /** It asks for its whole amount afresh each month, whatever is left over, so a row's bar marks off what was carried in. */
  afresh?: true;
}

/** What new YNAB's rules know of a month beyond the category's figures; nothing on YNAB 4's. */
export interface TargetContext {
  /**
   * The month is after the one we are in. YNAB's screen then counts nothing left over towards a weekly or monthly
   * "Refill up to", as it may yet be spent (its API still counts it; checked on screen with the DD Eval plan).
   */
  notBegun?: boolean;
  /** For a card's payment category, what the card owes, in the currency's units. */
  owed?: number;
}

const ZERO: MonthFigures = { budgeted: 0, activity: 0, available: 0 };

/** "Pay off balance by date" on a card's payment category, which YNAB keeps as a balance of nothing by a month. */
export const isPayoff = (t: Target): boolean =>
  t.type === 'TBD' && !!t.cardPayment && t.amount === 0 && t.targetMonth !== null;

/** Months from `a` to `b`, "yyyy-mm" each: 0 when the same. */
function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return by * 12 + bm - (ay * 12 + am);
}

/** How many months a repeating target's cycle runs, or null when it does not repeat (or repeats weekly). */
function cycleMonths(t: Target): number | null {
  const n = Math.max(1, t.cadenceFrequency || 1);
  if (t.cadence === 1) return n;
  if (t.cadence === 13) return 12 * n;
  if (t.cadence >= 3 && t.cadence <= 12) return t.cadence - 1;
  if (t.cadence === 14) return 24;
  return null;
}

/** How many times `weekday` falls in `month`, on or after day `from`. */
function weekdaysIn(month: string, weekday: number, from: number): number {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let count = 0;
  for (let d = from; d <= days; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === weekday) count++;
  return count;
}

const percentOf = (part: number, whole: number): number =>
  whole > 0 ? Math.floor(Math.min(1, Math.max(0, part) / whole) * 100) : 0;
const ceilDiv = (a: number, n: number): number => (n > 0 ? Math.ceil(a / n) : 0);

/**
 * How `t` stands in `month` ("yyyy-mm"). `figures` gives the category's figures for any month (undefined: none), and
 * `scale` the currency's units in one of its money (100 for cents). Null before the target was made, for a target with
 * no amount (but a card's payoff, whose amount is `context.owed`), and for a kind this version doesn't know.
 */
export function targetProgress(
  t: Target,
  month: string,
  figures: (month: string) => MonthFigures | undefined,
  scale: number,
  context: TargetContext = {},
): TargetProgress | null {
  const payoff = isPayoff(t) && context.owed !== undefined;
  const amount = payoff ? (context.owed ?? 0) : Math.round(t.amount * scale);
  const createdMonth = t.created?.slice(0, 7);
  if (!createdMonth || month < createdMonth || (amount <= 0 && !payoff)) return null;
  const f = figures(month) ?? ZERO;
  const start = f.available - f.budgeted - f.activity;
  // What a weekly or monthly refill counts as already there.
  const kept = context.notBegun ? Math.min(0, start) : start;
  const budgetedFrom = (from: string) => {
    let sum = 0;
    for (let m = from; m <= month; m = addMonths(m, 1)) sum += (figures(m) ?? ZERO).budgeted;
    return sum;
  };

  let need: number;
  let funded: number;
  let left: number;
  let percent: number;
  let over: number;
  let asks: number | undefined;
  const lastDay = (() => {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  })();
  let due: TargetProgress['due'] = 'month';
  let day: number | null = lastDay;
  let week: number | null = null;
  let anew = false;
  let weeks: number | undefined;
  let afresh = false;
  switch (t.type) {
    case 'TB':
    case 'TBD': {
      const by = t.type === 'TBD' ? (t.targetMonth ?? createdMonth) : null;
      const months = by && by >= month ? monthsBetween(month, by) + 1 : 0;
      if (payoff && by) {
        // What the card owes already has this month's spending and payments in it, so they count as there from the start.
        need = ceilDiv(Math.max(0, amount - (f.available - f.budgeted)), months);
        left = Math.max(0, amount - f.available);
        funded = f.available;
        for (let m = createdMonth; m <= month; m = addMonths(m, 1)) funded -= (figures(m) ?? ZERO).activity;
        percent = left === 0 ? 100 : percentOf(funded, funded + left);
        over = Math.max(months ? f.budgeted - need : 0, f.available - amount);
        if (by > month) due = 'later';
        break;
      }
      need = ceilDiv(Math.max(0, amount - start), months);
      funded = budgetedFrom(createdMonth);
      left = Math.max(0, amount - f.available);
      percent = percentOf(f.available, amount);
      over = Math.max(months ? f.budgeted - need : 0, f.available - amount);
      if (!by) due = 'eventually';
      else if (by > month) due = 'later';
      break;
    }
    case 'MF':
    case 'DEBT':
      need = amount;
      funded = f.budgeted;
      left = Math.max(0, need - funded);
      percent = percentOf(funded, need);
      over = f.budgeted - need;
      afresh = true;
      break;
    case 'NEED': {
      if (t.cadence === 2) {
        const createdDay = t.created ? Number(t.created.slice(8, 10)) || 1 : 1;
        const weekday = t.day ?? new Date(`${t.created}T00:00:00Z`).getUTCDay();
        weeks = weekdaysIn(month, weekday, month === createdMonth ? createdDay : 1);
        const whole = amount * weeks;
        need = t.wholeAmount ? whole : Math.max(0, whole - kept);
        funded = t.wholeAmount ? f.budgeted : kept + f.budgeted;
        anew = !t.wholeAmount && !!context.notBegun;
        left = Math.max(0, whole - funded);
        percent = percentOf(funded, whole);
        over = t.wholeAmount ? f.budgeted - need : funded - whole;
        asks = amount * weekdaysIn(month, weekday, 1);
        day = null;
        week = amount;
        break;
      }
      const cycle = cycleMonths(t);
      // When it is due: the month itself for a plain monthly target, else the next due month on or after this one.
      const first = t.targetMonth ?? (cycle ? addMonths(createdMonth, cycle - 1) : createdMonth);
      const dueMonth =
        !cycle || month <= first ? first : addMonths(first, Math.ceil(monthsBetween(first, month) / cycle) * cycle);
      // A cycle runs from the month after the last due month; the first, from the month the target was made.
      const opened = cycle && dueMonth !== first ? addMonths(dueMonth, 1 - cycle) : createdMonth;
      const cycleStart = opened > createdMonth ? opened : createdMonth;
      const months = month <= dueMonth ? monthsBetween(month, dueMonth) + 1 : 0;
      if (dueMonth > month) due = 'later';
      else if (t.day !== null && t.day >= 1 && t.day <= lastDay) day = t.day;
      if (t.wholeAmount) {
        const before = budgetedFrom(cycleStart) - f.budgeted;
        need = ceilDiv(Math.max(0, amount - before), months);
        funded = before + f.budgeted;
        afresh = cycle === 1 && dueMonth === month;
      } else {
        anew = !!context.notBegun && cycle === 1 && dueMonth === month;
        const there = anew ? kept : start;
        need = ceilDiv(Math.max(0, amount - there), months);
        funded = there + f.budgeted;
        if (cycle === 1 && dueMonth === month) asks = amount;
      }
      left = Math.max(0, amount - funded);
      percent = percentOf(funded, amount);
      over = asks === undefined ? f.budgeted - need : funded - amount;
      break;
    }
    default:
      return null;
  }
  // Snoozing changes the state, not the figure: YNAB still gives a snoozed target's goal_under_funded, and leaves the
  // category out of Underfunded's fills and filter by its state.
  const snoozed = t.snoozed === month;
  const underfunded = Math.max(0, need - f.budgeted);
  over = Math.max(0, Math.min(over, f.available));
  const state: TargetState = snoozed ? 'snoozed' : underfunded > 0 ? 'underfunded' : over > 0 ? 'overfunded' : 'funded';
  const measured = t.type === 'TB' || t.type === 'TBD';
  return {
    need,
    asks: asks ?? need,
    over,
    ...(measured && { balance: amount }),
    underfunded,
    funded,
    left,
    percent,
    state,
    due,
    day: due === 'month' ? day : null,
    week,
    ...(weeks !== undefined && { weeks }),
    ...(afresh && { afresh: true as const }),
    ...(anew && { anew: true as const }),
    ...(payoff && { payoff: true as const }),
  };
}

const MONTH = /^\d{4}-\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const optional = (v: unknown, re: RegExp): string | null => (typeof v === 'string' && re.test(v) ? v : null);

/** A target from what a targets file holds, or null when it isn't one this version can read. */
export function parseTarget(v: unknown): Target | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!TARGET_TYPES.includes(o.type as TargetType)) return null;
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount < 0) return null;
  const int = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isInteger(x) ? x : fallback);
  return {
    type: o.type as TargetType,
    amount: o.amount,
    cadence: int(o.cadence, 0),
    cadenceFrequency: int(o.cadenceFrequency, 1),
    day: typeof o.day === 'number' && Number.isInteger(o.day) ? o.day : null,
    wholeAmount: o.wholeAmount !== false,
    targetMonth: optional(o.targetMonth, MONTH),
    created: optional(o.created, DAY),
    snoozed: optional(o.snoozed, MONTH),
    ...(o.cardPayment === true && { cardPayment: true as const }),
  };
}
