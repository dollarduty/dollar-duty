// Days of Buffering: how long the money on budget would last if nothing more came in, as Toolkit for YNAB's "Add Days
// of Buffering" works it out (github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/days-of-buffering/index.js, MIT,
// Copyright (c) 2016 Kevin Brown). Adapted for this engine's entities and existing account balances, with no writes.
//
// - Balance: the working balances of the open on-budget accounts (Toolkit's getOnBudgetAccounts), credit cards included
//   unless the caller excludes them. Closed (hidden) accounts add no balance, but their past outflows still count.
// - Outflow: cleared or uncleared money out of an on-budget account, accepted, dated today or earlier, not a transfer,
//   not a starting balance or a balance adjustment, over at least 15 distinct transaction days (Toolkit's minimum
//   history). A split counts its lines that are not transfers, each rounded to the currency's decimals.
// - Lookback: Toolkit's months are 30 days each; transactions older than that are left out. The divisor is the shorter
//   of the lookback and the span between the oldest and newest eligible transactions, so a newer budget is not averaged
//   over a year it did not have.
// - Figure: balance divided by average daily outflow; one decimal below 10 days, whole days (floored) from 10 up, or
//   null when there are fewer than 15 days of history.
// It changes no money figure and works the same on YNAB 4's rules and new YNAB's: both supply the same account balances
// and transactions to it.
import { roundAmount } from '../core/currency';
import { isTransferPayee, SPLIT, STARTING_BALANCE_PAYEE } from '../core/schema';
import { MANUAL_ADJUSTMENT_PAYEE, RECONCILE_ADJUSTMENT_PAYEE } from './reconcile';
import type { Entity } from '../sync';

const DAY = 86_400_000;
/** Toolkit's minimum number of distinct days with an outflow before it reports a figure. */
const MIN_DAYS = 15;
/** Toolkit's default lookback, "Look Back 1 Year" (12 * 30 days). */
export const DAYS_OF_BUFFERING_LOOKBACK = 12;

export type DaysOfBufferingLookback = number | 'all';

export interface DaysOfBufferingAccount {
  id: string;
  onBudget: boolean;
  /** YNAB 4's account type, e.g. "Checking", "CreditCard". */
  type: string;
  /** Cleared plus uncleared, in the budget's currency. */
  balance: number;
  hidden?: boolean;
}

export interface DaysOfBufferingOptions {
  /** yyyy-mm-dd: the day the window is measured back from. */
  today: string;
  /** Months of 30 days to look back, or 'all' history. Defaults to 12 (one year). */
  lookbackMonths?: DaysOfBufferingLookback;
  /** Leave credit card balances out of the balance (Toolkit's optional setting). */
  excludeCreditCards?: boolean;
  /** The currency's decimals, to round each amount as desktop does. Defaults to 2. */
  digits?: number;
}

export interface DaysOfBufferingResult {
  /** On-budget working balances summed. */
  balance: number;
  /** Eligible outflows, positive. */
  totalOutflow: number;
  averageDailyOutflow: number;
  /** Days in the divisor (Toolkit's availableDates). */
  daysOfBudgeting: number;
  /** Distinct days with an eligible outflow. */
  spendingDays: number;
  /** The figure in days, rounded as Toolkit rounds it; null with fewer than 15 spending days. */
  days: number | null;
}

const dayNumber = (date: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.round(ms / DAY);
};

/**
 * Days of Buffering for one budget, from its existing account balances and its transaction entities of any rules.
 */
export function daysOfBuffering(entities: Iterable<Entity>, accounts: readonly DaysOfBufferingAccount[], options: DaysOfBufferingOptions): DaysOfBufferingResult {
  const all = [...entities];
  const today = dayNumber(options.today);
  const lookbackMonths = options.lookbackMonths ?? DAYS_OF_BUFFERING_LOOKBACK;
  const lookbackDays = lookbackMonths === 'all' ? 0 : Math.max(0, lookbackMonths) * 30;
  const digits = options.digits ?? 2;
  const open = accounts.filter((a) => !a.hidden);
  const balance = roundAmount(open.filter((a) => a.onBudget && !(options.excludeCreditCards && a.type === 'CreditCard')).reduce((sum, a) => sum + a.balance, 0), digits);
  // Closed accounts' outflows were spending too: only their balance is left out.
  const onBudget = new Set(accounts.filter((a) => a.onBudget).map((a) => a.id));
  const skippedPayees = new Set([STARTING_BALANCE_PAYEE, RECONCILE_ADJUSTMENT_PAYEE, MANUAL_ADJUSTMENT_PAYEE]);
  const payees = new Map(all.filter((e) => e.entityType === 'payee' && !e.isTombstone).map((e) => [e.entityId, String(e.name ?? '')]));
  const skippedPayee = (payeeId: unknown) => isTransferPayee(payeeId) || skippedPayees.has(payees.get(String(payeeId ?? '')) ?? '');
  const isTransfer = (e: Entity) => Boolean(e.transferTransactionId || e.targetAccountId) || isTransferPayee(e.payeeId);
  /** What a transaction takes out, positive: a split's non-transfer lines, else its own amount. */
  const outflowOf = (e: Entity): number => {
    if (e.categoryId === SPLIT && Array.isArray(e.subTransactions)) {
      let net = 0;
      for (const sub of e.subTransactions as Entity[]) {
        if (sub.isTombstone || isTransfer(sub) || skippedPayee(sub.payeeId)) continue;
        net += roundAmount(Number(sub.amount) || 0, digits);
      }
      return Math.max(0, -net);
    }
    if (isTransfer(e)) return 0;
    return Math.max(0, -roundAmount(Number(e.amount) || 0, digits));
  };

  let totalOutflow = 0;
  let minDay = Number.POSITIVE_INFINITY;
  let maxDay = Number.NEGATIVE_INFINITY;
  const spendingDays = new Set<number>();
  if (today !== null) {
    for (const e of all) {
      if (e.entityType !== 'transaction' || e.isTombstone || e.accepted === false) continue;
      if (!onBudget.has(String(e.accountId))) continue;
      if (skippedPayee(e.payeeId)) continue;
      const day = dayNumber(typeof e.date === 'string' ? e.date : '');
      // A future-dated transaction has not been spent yet.
      if (day === null || day > today) continue;
      if (lookbackDays > 0 && today - day >= lookbackDays) continue;
      const outflow = outflowOf(e);
      if (!(outflow > 0)) continue;
      totalOutflow = roundAmount(totalOutflow + outflow, digits);
      spendingDays.add(day);
      if (day < minDay) minDay = day;
      if (day > maxDay) maxDay = day;
    }
  }

  const span = spendingDays.size > 0 ? maxDay - minDay : 0;
  const daysOfBudgeting = lookbackDays !== 0 ? Math.min(lookbackDays, span) : span;
  const averageDailyOutflow = daysOfBudgeting > 0 ? totalOutflow / daysOfBudgeting : 0;
  const raw = averageDailyOutflow > 0 ? balance / averageDailyOutflow : 0;
  const days = spendingDays.size < MIN_DAYS || !(averageDailyOutflow > 0) ? null : raw < 10 ? Math.round(raw * 10) / 10 : Math.floor(raw);
  return { balance, totalOutflow, averageDailyOutflow, daysOfBudgeting, spendingDays: spendingDays.size, days };
}

/** What both views call it, so the phone and the desktop say the same thing. */
export const DAYS_OF_BUFFERING_WORDS = {
  label: 'Days of Buffering',
  days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
  /** Shown when there is not yet enough history for a figure. */
  none: '—',
  /** Its tooltip: what the figure means. */
  about: 'How many days your on-budget money would last at your average daily outflow, leaving out transfers.',
  /** Its tooltip when it cannot be worked out yet. */
  needsHistory: 'Needs at least 15 days of spending history.',
} as const;

/** The figure as both views write it, or a dash before there is enough history. */
export const daysOfBufferingText = (result: Pick<DaysOfBufferingResult, 'days'> | null | undefined): string =>
  result?.days == null ? DAYS_OF_BUFFERING_WORDS.none : DAYS_OF_BUFFERING_WORDS.days(result.days);
