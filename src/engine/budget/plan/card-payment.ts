// Record payment: what a payment to a card starts with, the same on the phone and on desktop. It is only a suggestion for
// the new transaction's form; what is saved is an ordinary transfer, which YNAB 4 reads as any other.
// Checked against new YNAB's own Record Payment (web app, the DD Eval plan): it opens a new row on the card
// with Inflow filled in from the payment category's Available ($191.10 on a card owing $841.10), and blank when that is
// $0.00 (a line of credit owing $400.00). Ours differs in two ways, on purpose: never more than the card owes, so money
// set aside ahead isn't sent as an overpayment, and the paying account is filled in from the card's last payment.
// On YNAB 4's rules a card has no payment category, so the amount is what the card owes.
import { type Currency, roundAmount } from '../../core/currency';
import { isCardType, preYnabDebtCategoryId } from '../../core/schema';
import type { BudgetData } from '../model';

export interface CardPayment {
  cardId: string;
  /** The account that made the card's last payment, or its next scheduled one; null when there is none to go by. */
  from: string | null;
  /** What the card owes: its working balance below zero, 0 when it isn't. */
  owed: number;
  /** What the payment category holds this month; null where there is none (YNAB 4's rules, a card off budget). */
  setAside: number | null;
  /** The amount to start with; 0 for a blank one. */
  amount: number;
  /** The next payment to the card already scheduled. */
  scheduled: { date: string; amount: number } | null;
}

type PaymentView = Pick<BudgetData, 'accounts' | 'months' | 'scheduled' | 'rules'> & {
  currency: Pick<Currency, 'digits'>;
  today: string;
};

/** The payment to start for an open card; null for any other account. */
export function cardPayment(view: PaymentView, accountId: string): CardPayment | null {
  const card = view.accounts.find((a) => a.id === accountId);
  if (!card || !isCardType(card.type)) return null;
  const owed = roundAmount(Math.max(0, -card.balance), view.currency.digits);
  const month = view.months.find((m) => m.month === view.today.slice(0, 7));
  const setAside =
    view.rules === 'nynab' && card.onBudget ? (month?.categories[preYnabDebtCategoryId(card.id)]?.[2] ?? 0) : null;
  // A schedule is kept on either of the two accounts: a payment is money out of the other one, or into the card.
  const next = view.scheduled.find(
    (s) =>
      (s.transferAccountId === card.id && s.amount < 0) ||
      (s.accountId === card.id && s.transferAccountId !== null && s.amount > 0),
  );
  const nextFrom = next && (next.accountId === card.id ? next.transferAccountId : next.accountId);
  const from = card.paidFrom ?? (nextFrom && view.accounts.some((a) => a.id === nextFrom) ? nextFrom : null);
  return {
    cardId: card.id,
    from,
    owed,
    setAside,
    amount: setAside === null ? owed : Math.max(0, Math.min(setAside, owed)),
    scheduled: next ? { date: next.date, amount: Math.abs(next.amount) } : null,
  };
}

/** The open card whose payment category this is, on new YNAB's rules; null for any other category. */
export function cardOfPayment(view: Pick<BudgetData, 'accounts' | 'rules'>, categoryId: string): string | null {
  if (view.rules !== 'nynab') return null;
  return (
    view.accounts.find((a) => a.onBudget && isCardType(a.type) && preYnabDebtCategoryId(a.id) === categoryId)?.id ??
    null
  );
}

export const CARD_PAYMENT_WORDS = { setAside: 'Set aside', owed: 'Owed' };

/**
 * The one thing to know about a payment of `amount`, or '': it takes more than is set aside for it (its category is then
 * overspent), it is more than the card owes, or a payment is already scheduled.
 */
export function paymentNote(
  p: CardPayment,
  amount: number | null,
  currency: Pick<Currency, 'digits' | 'format' | 'longDate'>,
): string {
  const paying = amount ?? 0;
  const beyond = (held: number) => (paying > 0 ? roundAmount(paying - Math.max(0, held), currency.digits) : 0);
  if (p.setAside !== null && beyond(p.setAside) > 0)
    return `${currency.format(beyond(p.setAside))} more than you set aside. The payment category will be overspent.`;
  if (beyond(p.owed) > 0) return `${currency.format(beyond(p.owed))} more than the card owes.`;
  return p.scheduled
    ? `A payment of ${currency.format(p.scheduled.amount)} is already scheduled for ${currency.longDate(p.scheduled.date)}.`
    : '';
}
