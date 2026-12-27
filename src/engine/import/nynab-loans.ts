// New YNAB's loans: their details, and the interest and escrow it charges, which its export leaves out.
import { idFromSeed } from '../budget/changes';
import { type LoanKind, type LoanTerms, onDay } from '../core/loans';
import type { NynabAccount, NynabAccountType, NynabTransaction } from '../core/nynab-types';

const LOAN_KIND: Partial<Record<NynabAccountType, LoanKind>> = {
  mortgage: 'mortgage',
  autoLoan: 'auto',
  studentLoan: 'student',
  personalLoan: 'personal',
  medicalDebt: 'medical',
  otherDebt: 'other',
};

/** An account's loan details as new YNAB keeps them, in Dollar Duty's terms; null when it has none. */
export function nynabLoan(a: NynabAccount): LoanTerms | null {
  const by = (d: Record<string, number> | null | undefined, unit: number) =>
    Object.fromEntries(Object.entries(d ?? {}).map(([day, v]) => [day.slice(0, 10), v / unit]));
  const rates = by(a.debt_interest_rates, 1000);
  const payments = by(a.debt_minimum_payments, 1000);
  const escrow = by(a.debt_escrow_amounts, 1000);
  if (!Object.keys(rates).length && !Object.keys(payments).length && !Object.keys(escrow).length) return null;
  return { kind: LOAN_KIND[a.type] ?? 'other', rates, payments, escrow };
}

/** The payee of the charges made for a loan's interest, standing for its own id in the source too. */
export const INTEREST_PAYEE = 'Interest';

/**
 * The interest and escrow new YNAB charges a loan, as transactions: its API counts them in the account's balance and gives
 * no transaction for them. YNAB charges them as each payment comes in: a twelfth of the yearly rate on what is owed then,
 * rounded, and the escrow, never more than the payment. The API gives only the total; on the DD Eval plan's three loans
 * this comes to it exactly for one and a cent under for two, so a remainder of up to a cent a payment goes on the last
 * charge. When it is further out (a rate changed since, say), one charge for the whole of it is dated the last
 * transaction. None when the balance already adds up, or is out some way interest can't explain: the import's own check
 * then refuses the account.
 */
export function loanCharges(a: NynabAccount, own: NynabTransaction[], scale: number): NynabTransaction[] {
  const terms = LOAN_KIND[a.type] && !a.on_budget ? nynabLoan(a) : null;
  if (!terms || !own.length) return [];
  type Cleared = 'cleared' | 'uncleared';
  const stateOf = (t: NynabTransaction): Cleared => (t.cleared === 'uncleared' ? 'uncleared' : 'cleared');
  const sum = (ts: NynabTransaction[], state: Cleared) =>
    ts.reduce((n, t) => (stateOf(t) === state ? n + t.amount : n), 0);
  const missing = {
    cleared: a.cleared_balance - sum(own, 'cleared'),
    uncleared: a.uncleared_balance - sum(own, 'uncleared'),
  };
  if ((!missing.cleared && !missing.uncleared) || missing.cleared > 0 || missing.uncleared > 0) return [];

  const charge = (of: NynabTransaction, amount: number, cleared: Cleared): NynabTransaction => ({
    id: idFromSeed(`nynab/interest/${cleared}/${of.id}`),
    date: of.date,
    amount,
    memo: Object.keys(terms.escrow).length ? 'Interest and escrow' : null,
    cleared,
    approved: true,
    account_id: a.id,
    payee_id: INTEREST_PAYEE,
    deleted: false,
  });
  // A day's charges before its payments: a loan that starts the day of its first payment owes it all then.
  const days = [...own].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.amount - y.amount));
  const made: NynabTransaction[] = [];
  let owed = 0;
  for (const t of days) {
    if (t.amount > 0 && owed > 0 && t.transfer_account_id) {
      const interest = (Math.round((owed * scale * onDay(terms.rates, t.date)) / 1200 / 1000) * 1000) / scale;
      const due = Math.min(t.amount, interest + Math.round(onDay(terms.escrow, t.date) * 1000));
      if (due > 0) made.push(charge(t, -due, stateOf(t)));
      owed += due;
    }
    owed -= t.amount;
  }
  // Rounding differs from YNAB's by up to a cent a payment: the last charge of each state takes what is over.
  const settled = (['cleared', 'uncleared'] as const).every((state) => {
    const mine = made.filter((t) => t.cleared === state);
    const over = missing[state] - sum(mine, state);
    if (Math.abs(over) > (mine.length * 1000) / scale) return false;
    const last = mine[mine.length - 1];
    if (last) last.amount += over;
    return true;
  });
  if (settled) return made;
  return (['cleared', 'uncleared'] as const).flatMap((state) =>
    missing[state] ? [charge(days[days.length - 1], missing[state], state)] : [],
  );
}
