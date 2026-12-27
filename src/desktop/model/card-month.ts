// A card's month as new YNAB's inspector lays it out for its payment category: what was owed coming in, what the card
// spent, what was paid to it, and what is owed at the month's end. Read from the register's rows, signed as the register
// signs them, and added in the currency's smallest unit, so the three always make the fourth. New YNAB's interest and
// fees have no line: nothing in the budget marks a row as one, so they are part of spending.
import {
  type Account,
  type Currency,
  type Transaction,
  type CategoryMonth,
  roundAmount,
  type TargetProgress,
} from '../../engine/budget/model';
import { cardsOwe, underfundedOf } from '../../engine/budget/plan';

export interface CardMonth {
  prior: number;
  /** Everything on the card that month but payments: purchases, refunds, cash taken from it, balances moved. */
  spending: number;
  /** Money moved to the card from an account that isn't a card. */
  payments: number;
  current: number;
}

/** The card's `rows` (all of them, not only those a register lists first) through `month` ("yyyy-mm"). */
export function cardMonth(
  rows: readonly Transaction[],
  accounts: readonly Pick<Account, 'id' | 'type'>[],
  month: string,
  digits: number,
): CardMonth {
  const scale = 10 ** digits;
  const units = (n: number) => Math.round(n * scale);
  // What counts as a card is cardsOwe's to say: it has an entry for each.
  const payers = new Set(
    accounts.filter((a) => !Object.keys(cardsOwe([{ ...a, onBudget: true, balance: 0 }])).length).map((a) => a.id),
  );
  const paid = (amount: number, from: string | null | undefined) =>
    amount > 0 && payers.has(from ?? '') ? units(amount) : 0;
  let prior = 0;
  let spending = 0;
  let payments = 0;
  for (const t of rows) {
    const m = t.date.slice(0, 7);
    if (m > month) continue;
    // A starting balance is what was owed coming in, not something spent in its month.
    if (m < month || (t.payee === 'Starting Balance' && !t.transferAccountId)) {
      prior += units(t.amount);
      continue;
    }
    const payment = t.lines
      ? t.lines.reduce((sum, l) => sum + (l.transfer ? paid(l.amount, l.transferAccountId) : 0), 0)
      : paid(t.amount, t.transferAccountId);
    payments += payment;
    spending += units(t.amount) - payment;
  }
  const money = (n: number) => n / scale;
  return {
    prior: money(prior),
    spending: money(spending),
    payments: money(payments),
    current: money(prior + spending + payments),
  };
}

/**
 * How much more the card's payment category needs to pay off what the card owes now, by Auto-Assign's Underfunded; 0
 * when it holds enough. Also 0 for a month gone by, and for a card paid off by a date, which asks a month's share alone.
 */
export function shortToPayOff(
  categoryId: string,
  cell: CategoryMonth | undefined,
  target: TargetProgress | undefined,
  accounts: Parameters<typeof cardsOwe>[0],
  month: string,
  today: string,
  currency: Pick<Currency, 'digits'>,
): number {
  const owed = cardsOwe(accounts)[categoryId];
  if (!owed || target?.payoff || month < today.slice(0, 7)) return 0;
  return Math.max(0, roundAmount(underfundedOf(categoryId, cell, undefined, owed), currency.digits));
}
