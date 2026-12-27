// A budget's targets as the session keeps them: every device's targets files merged (sync/entries-file.ts), read into
// the targets the maths knows (core/targets.ts). A removed target, or one this version can't read, is no target.
import type { Currency } from '../../core/currency';
import type { Rules } from '../../core/math';
import { isPayoff, parseTarget, type Target, type TargetProgress } from '../../core/targets';
import { type BarParts, progress } from './progress';
import type { Bills, CategoryMonth } from '../model';
import type { Entries } from '../../sync';

/** The targets in effect on `rules`, by category id: a card payment target only on new YNAB's (Target.cardPayment). An earlier
 * version kept one beside a budget imported on YNAB 4's, out of effect. */
export function liveTargets(entries: Entries | undefined, rules: Rules): Record<string, Target> {
  const all = keptTargets(entries);
  return rules === 'nynab' ? all : Object.fromEntries(Object.entries(all).filter(([, t]) => !t.cardPayment));
}

/** Every target kept, in effect or not, by category id. */
export function keptTargets(entries: Entries | undefined): Record<string, Target> {
  const live: Record<string, Target> = {};
  for (const [id, e] of Object.entries(entries ?? {})) {
    const t = e.value === null ? null : parseTarget(e.value);
    if (t) live[id] = t;
  }
  return live;
}

/** What both views say about a target, so the phone and desktop say the same thing. */
export const TARGET_WORDS = {
  /** A row's caption while its target falls short: "$50.00 more needed by the 30th", "$75.00 needed this month". */
  needed: (amount: string, more = true, when = '') => `${amount} ${more ? 'more ' : ''}needed${when ? ` ${when}` : ''}`,
  /** When it is needed by, as new YNAB's row says it. */
  when: (due: TargetProgress['due'], day: number | null) =>
    due === 'eventually' ? 'eventually' : due === 'month' && day ? `by the ${ordinal(day)}` : 'this month',
  funded: 'Funded',
  onTrack: 'On Track',
  fullySpent: 'Fully Spent',
  overspent: 'Overspent',
  /** A row's caption while its target is snoozed this month. */
  snoozed: 'Snoozed',
  /** The Available pill's tooltip, and its name for screen readers, while its target falls short. */
  pill: (amount: string) => `Underfunded: ${amount} more needed this month`,
  /** The same for a card's payment category with no target: what the card owes beyond what is set aside for it. */
  cardShort: (amount: string) => `The card owes ${amount} more than this holds`,
  /** The same where the month's schedules will take more than is there (Month.bills): what is due, and what covers it. */
  bills: (due: string, amount: string) => `${due} is scheduled this month: ${amount} more needed to cover it`,
  /** A row's caption for that, after "$240.00 more needed". */
  billsWhen: 'for scheduled bills',
  /** Quick Budget's fill of every target still short this month. */
  fill: 'Underfunded',
  /** What Quick Budget asks before that fill: every target short this month, and every overspent category. */
  fillQuestion: (categories: number, month: string, amount: string) =>
    `Budget what ${categories === 1 ? 'a category still needs' : `${categories} categories still need`} in ${month}? This adds ${amount}.`,
} as const;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * What a target asks, as new YNAB's Target card says it: "Set aside another ₹150.00 each month", "Refill up to ₹25.00
 * each week, by Saturday", "Have a balance of ₹1,000.00 by December 2027". `money` formats an amount, `month` a "yyyy-mm".
 */
export function describeTarget(t: Target, money: (amount: number) => string, month: (m: string) => string): string {
  const amount = money(t.amount);
  // A day of the month, for a target that has one: "by the 15th of October 2027".
  const day = t.type === 'NEED' && t.cadence !== 2 && t.day ? `the ${ordinal(t.day)}` : '';
  const when = t.targetMonth ? `${day && `${day} of `}${month(t.targetMonth)}` : '';
  const by = when && ` by ${when}`;
  if (isPayoff(t)) return `Pay off the balance${by}`;
  if (t.type === 'TB' || t.type === 'TBD') return `Have a balance of ${amount}${by}`;
  if (t.type === 'MF') return `Assign ${amount} each month`;
  if (t.type === 'DEBT') return `Pay ${amount} each month`;
  const how = t.wholeAmount ? 'Set aside another' : 'Refill up to';
  const next = when ? `, next by ${when}` : day && `, by ${day}`;
  const n = Math.max(1, t.cadenceFrequency || 1);
  if (t.cadence === 2)
    return `${how} ${amount} ${n > 1 ? `every ${n} weeks` : 'each week'}${t.day !== null && WEEKDAYS[t.day] ? `, by ${WEEKDAYS[t.day]}` : ''}`;
  if (t.cadence === 1) return `${how} ${amount} ${n > 1 ? `every ${n} months` : 'each month'}${next}`;
  if (t.cadence === 13) return `${how} ${amount} ${n > 1 ? `every ${n} years` : 'each year'}${next}`;
  if (t.cadence >= 3 && t.cadence <= 12) return `${how} ${amount} every ${t.cadence - 1} months${next}`;
  if (t.cadence === 14) return `${how} ${amount} every 2 years${next}`;
  return `Set aside ${amount}${by}`;
}

export const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/**
 * What a category's row says under its name, as new YNAB's does, the same on the phone and the desktop:
 * - overspent: "Overspent · $60.00 of $40.00";
 * - needed: a target short this month ("$50.00 more needed by the 30th"), or a balance with no date not yet reached
 *   ("$2,000.00 needed eventually"); "more" once anything is assigned towards it;
 * - status: a target met ("Funded", or "On Track" when it is due a later month) or snoozed, with what was spent after it;
 * - scheduled bills this month Available can't cover, where they need more than the target (YNAB marks the pill alone;
 *   the phone has no tooltip to say why it is yellow);
 *   "Fully Spent" once everything there was is spent;
 * - spent: no target, "Spent $X of $Y" once anything is spent.
 * A card's payment category says nothing (YNAB's doesn't): its Available is what goes to the card.
 */
export type RowCaption =
  | { kind: 'overspent'; spent: number; of: number }
  | { kind: 'needed'; amount: number; more: boolean; when: string }
  | { kind: 'status'; text: string; spent: number; of: number }
  | { kind: 'spent'; spent: number; of: number };

export function rowCaption(
  cell: CategoryMonth,
  target: TargetProgress | undefined,
  currency: Currency,
  debt = false,
  bills?: Bills,
): RowCaption | null {
  if (debt) return null;
  const p = progress(cell, currency);
  const [, , available] = cell;
  const spent = currency.sign(p.spent) > 0;
  // Below zero: what this month spent of what it had, or, with nothing spent (a balance that came in below zero), the word alone.
  if (currency.sign(available) < 0)
    return spent
      ? { kind: 'overspent', spent: p.spent, of: p.of }
      : { kind: 'status', text: TARGET_WORDS.overspent, spent: 0, of: 0 };
  if (bills && currency.sign(bills.short - (target?.state === 'underfunded' ? target.underfunded : 0)) > 0)
    return { kind: 'needed', amount: bills.short, more: true, when: TARGET_WORDS.billsWhen };
  if (target?.state === 'snoozed')
    return { kind: 'status', text: TARGET_WORDS.snoozed, spent: spent ? p.spent : 0, of: p.of };
  if (target?.state === 'underfunded') {
    // "more" once anything counts towards it, or while it is due this month (YNAB's "$50.00 more needed this month").
    // A refill in a month not begun counts nothing yet ("$50.00 needed").
    const more = !(currency.sign(target.funded) <= 0 && (target.due === 'later' || target.anew));
    return { kind: 'needed', amount: target.underfunded, more, when: TARGET_WORDS.when(target.due, target.day) };
  }
  if (target?.due === 'eventually' && currency.sign(target.left) > 0)
    return {
      kind: 'needed',
      amount: target.left,
      more: currency.sign(target.funded) > 0,
      when: TARGET_WORDS.when('eventually', null),
    };
  if (spent && currency.sign(available) === 0)
    return { kind: 'status', text: TARGET_WORDS.fullySpent, spent: 0, of: 0 };
  if (target)
    return {
      kind: 'status',
      text: target.due === 'later' ? TARGET_WORDS.onTrack : TARGET_WORDS.funded,
      spent: spent ? p.spent : 0,
      of: p.of,
    };
  return spent ? { kind: 'spent', spent: p.spent, of: p.of } : null;
}

/**
 * A caption's words with its figures apart, for a view to draw each figure as money, in two pieces: what matters, then
 * what adds to it ([[40, ' more needed'], ['by the 30th']], [['Funded'], ['· Spent ', 40, ' of ', 150]]). A row too narrow
 * for both shows the first alone, so a figure is never cut short.
 */
export function captionChunks(c: RowCaption): [(string | number)[], (string | number)[]] {
  const spentOf = (spent: number, of: number): (string | number)[] => ['Spent ', spent, ' of ', of];
  if (c.kind === 'overspent') return [[TARGET_WORDS.overspent], ['· ', c.spent, ' of ', c.of]];
  if (c.kind === 'needed') return [[c.amount, ` ${c.more ? 'more ' : ''}needed`], [c.when]];
  if (c.kind === 'spent') return [spentOf(c.spent, c.of), []];
  return c.spent > 0 ? [[c.text], ['· ', ...spentOf(c.spent, c.of)]] : [[c.text], []];
}

/** The whole caption in one: ['Spent ', 40, ' of ', 150]. */
export function captionParts(c: RowCaption): (string | number)[] {
  const [main, more] = captionChunks(c);
  return more.length ? [...main, ' ', ...more] : main;
}

/**
 * What a row's bar (barParts) shows, in words, the same on the phone and the desktop: its tooltip and what a screen
 * reader hears ("Spent $10.00 · $20.00 left · $70.00 needed this month").
 */
export function barWords(
  b: BarParts,
  target: TargetProgress | undefined,
  currency: Currency,
  format: (n: number) => string = (n) => currency.format(n),
): string {
  // `format` is the view's own, so Hide Amounts' bullets reach the bar's spoken words and tooltip too.
  const f = format;
  const words: string[] = [];
  if (currency.sign(b.spent) > 0) words.push(`Spent ${f(b.spent)}`);
  if (currency.sign(b.over) > 0) words.push(`${f(b.over)} overspent`);
  const left = b.available + (b.aside ?? 0);
  if (currency.sign(left) > 0) words.push(`${f(left)} left`);
  if (currency.sign(b.needed) > 0)
    words.push(`${f(b.needed)} needed ${TARGET_WORDS.when(target?.due ?? 'month', target?.day ?? null)}`);
  if (currency.sign(b.later) > 0) words.push(`${f(b.later)} still to go`);
  return words.length ? words.join(' · ') : 'Nothing assigned or spent';
}

/**
 * Where a bar is marked off, as shares of it: between what was carried in and what the month asks afresh, or where a
 * weekly target's weeks meet, never more than the month has.
 */
export function barWeeks(b: BarParts): number[] {
  if (b.carried) return b.whole > b.carried ? [b.carried / b.whole] : [];
  const ticks: number[] = [];
  if (b.week && b.week > 0 && b.whole > 0)
    for (let at = b.week; at < b.whole - b.week / 100 && ticks.length < (b.weeks ?? 6); at += b.week)
      ticks.push(at / b.whole);
  return ticks;
}
