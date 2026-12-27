// A budget's loan details as the session keeps them: every device's loans files merged (sync/entries-file.ts), read into
// the terms the maths knows (core/loans.ts), and the payoff panel's figures and words, shared by phone and desktop.
import {
  type LoanKind,
  type LoanTerms,
  missingCharges,
  onDay,
  parseLoan,
  paymentFor,
  payoff,
  type Payoff,
} from '../../core/loans';
import { STARTING_BALANCE_PAYEE } from '../../core/schema';
import type { Entries } from '../../sync';
import type { Account, BudgetData, Draft } from '../model';

/** The loan details in effect, by account id. A removed entry, or one this version can't read, is none. */
export function liveLoans(entries: Entries | undefined): Record<string, LoanTerms> {
  const live: Record<string, LoanTerms> = {};
  for (const [id, e] of Object.entries(entries ?? {})) {
    const t = e.value === null ? null : parseLoan(e.value);
    if (t) live[id] = t;
  }
  return live;
}

/** A payoff in money (not the currency's units). */
export interface PlanPayoff {
  months: number | null;
  paidOff: string | null;
  interest: number | null;
}

/** What the payoff panel shows for a loan, in money (not the currency's units). */
export interface LoanPlan {
  rate: number;
  payment: number;
  escrow: number;
  /** As the minimum payment pays it. */
  base: PlanPayoff;
  /** With the extra payments added; the same as `base` without one. */
  withExtra: PlanPayoff;
  /** What is owed now and after each month, in money, for each of the two; null when never paid off. `withExtra` is also null without an extra payment. */
  balances: { base: number[] | null; withExtra: number[] | null };
  /** Interest and months the extra payment saves; null when either never pays off. */
  saved: { interest: number; months: number } | null;
}

/**
 * The payoff of a loan with `terms` and `balance` (the account's working balance in money, negative for a debt) on
 * `today` (yyyy-mm-dd), paying `extra` more a month. Worked in the currency's units (`digits` decimal places), so each
 * month's interest is rounded as a lender rounds it. `once` is a one-time extra payment made next month.
 */
export function loanPlan(
  terms: LoanTerms,
  balance: number,
  today: string,
  extra: number,
  digits: number,
  once = 0,
): LoanPlan {
  const scale = 10 ** digits;
  const units = (m: number) => Math.round(m * scale);
  const rate = onDay(terms.rates, today);
  const payment = onDay(terms.payments, today);
  const escrow = onDay(terms.escrow, today);
  const owed = Math.max(0, units(-balance));
  const month = today.slice(0, 7);
  const inMoney = (p: Payoff): PlanPayoff => ({ ...p, interest: p.interest === null ? null : p.interest / scale });
  const run = (more: number, lump: number) => {
    const series: number[] = [];
    const p = payoff(owed, rate, units(payment), units(escrow), more, month, lump, series);
    return { p, series: p.months === null ? null : series.map((n) => n / scale) };
  };
  const plain = run(0, 0);
  const whatIf = extra > 0 || once > 0 ? run(units(Math.max(0, extra)), units(Math.max(0, once))) : null;
  const base = plain.p;
  const withExtra = whatIf?.p ?? base;
  const saved =
    base.months !== null && withExtra.months !== null
      ? { interest: ((base.interest ?? 0) - (withExtra.interest ?? 0)) / scale, months: base.months - withExtra.months }
      : null;
  return {
    rate,
    payment,
    escrow,
    base: inMoney(base),
    withExtra: inMoney(withExtra),
    balances: { base: plain.series, withExtra: whatIf?.series ?? null },
    saved,
  };
}

/**
 * What to pay each month to have a loan paid off by the month `by` (yyyy-mm), the first payment next month: the whole
 * payment (escrow included) and how much of it is above the minimum, in money. The minimum payment when that already gets
 * there; null when `by` is this month or earlier. `once` is a one-time extra payment made next month.
 */
export function loanPaymentBy(
  terms: LoanTerms,
  balance: number,
  today: string,
  by: string,
  digits: number,
  once = 0,
): { payment: number; extra: number } | null {
  const scale = 10 ** digits;
  const units = (m: number) => Math.round(m * scale);
  const [y, m] = today.split('-').map(Number);
  const [byY, byM] = by.split('-').map(Number);
  const needed = paymentFor(
    Math.max(0, units(-balance)),
    onDay(terms.rates, today),
    units(onDay(terms.escrow, today)),
    (byY - y) * 12 + byM - m,
    units(Math.max(0, once)),
  );
  if (needed === null) return null;
  const minimum = units(onDay(terms.payments, today));
  return { payment: Math.max(needed, minimum) / scale, extra: Math.max(0, needed - minimum) / scale };
}

/** A typed yearly rate in percent, 0–100; null when it isn't one. Blank is none (0). */
export function typedRate(text: string): number | null {
  const t = text.trim().replace('%', '').replace(',', '.');
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** The account types a loan's details belong to: YNAB 4's liabilities (new YNAB's loans arrive as these). */
export const LOAN_ACCOUNT_TYPES = ['Mortgage', 'OtherLiability'] as const;

/** Whether an account offers its loan details: a loan type, or one that already has details. */
export function isLoanAccount(account: { id: string; type: string }, loans: Record<string, LoanTerms>): boolean {
  return (LOAN_ACCOUNT_TYPES as readonly string[]).includes(account.type) || !!loans[account.id];
}

/** A payment to a loan with no interest recorded, and the charge offered for it, in money. */
export interface LoanOffer {
  accountId: string;
  accountName: string;
  /** The payment's transaction in the loan's account. */
  payment: string;
  date: string;
  /** Positive. */
  amount: number;
  /** Whether the charge holds escrow too. */
  escrow: boolean;
  /** As the payment is: its charge clears with it. */
  cleared: boolean;
}

/**
 * The charges to offer for a loan's payments, oldest first (core/loans.ts missingCharges says which). Off-budget accounts
 * only, as new YNAB's loans are: in the budget, interest would need a category. A payment that is a line of a split is
 * left alone: whoever split it put the interest and escrow in the other lines.
 */
export function loanOffers(account: Account, terms: LoanTerms | undefined, today: string, digits: number): LoanOffer[] {
  if (!terms || account.onBudget || account.hidden) return [];
  const units = (m: number) => Math.round(m * 10 ** digits);
  const rows = account.transactions.map((t) => ({
    id: t.id,
    date: t.date,
    amount: units(t.amount),
    kind: t.transferAccountId
      ? t.amount > 0 && !t.splitLine
        ? ('payment' as const)
        : ('other' as const)
      : t.amount < 0 && t.payee !== STARTING_BALANCE_PAYEE
        ? ('charge' as const)
        : ('other' as const),
  }));
  const cleared = new Set(account.transactions.filter((t) => t.cleared).map((t) => t.id));
  return missingCharges(terms, rows, units(-account.balance), today, digits, account.more).map((m) => ({
    accountId: account.id,
    accountName: account.name,
    payment: m.payment,
    date: m.date,
    amount: m.amount / 10 ** digits,
    escrow: onDay(terms.escrow, m.date) > 0,
    cleared: cleared.has(m.payment),
  }));
}

/** What the offers are read from: the budget's view, or as much of it. */
type LoanView = Pick<BudgetData, 'accounts' | 'currency'> & {
  loaded: boolean;
  today: string;
  loans: Record<string, LoanTerms>;
};

/**
 * The offers for payments that came in since the last call (entered here, by a schedule or by another device), for a
 * toast. `seen` holds the loans' transactions seen so far; null before the first look at a loaded budget, which offers
 * none. A payment is offered this way once: undoing or skipping its charge doesn't bring the toast back.
 */
export function freshLoanOffers(
  view: LoanView,
  seen: Set<string> | null,
): { offers: LoanOffer[]; seen: Set<string> | null } {
  if (!view.loaded) return { offers: [], seen };
  const loans = view.accounts.filter((a) => isLoanAccount(a, view.loans));
  const offers = seen
    ? loans
        .flatMap((a) => loanOffers(a, view.loans[a.id], view.today, view.currency.digits))
        .filter((o) => !seen.has(o.payment))
    : [];
  const now = new Set(seen);
  for (const a of loans) for (const t of a.transactions) now.add(t.id);
  return { offers, seen: now };
}

/** Whether an offer made a while ago (a toast's) still stands: its payment is there and nothing has been recorded for it since. */
export function stillOffered(view: LoanView, offer: LoanOffer): boolean {
  const account = view.accounts.find((a) => a.id === offer.accountId);
  return (
    !!account &&
    loanOffers(account, view.loans[account.id], view.today, view.currency.digits).some(
      (o) => o.payment === offer.payment,
    )
  );
}

/** The transaction an offer makes, as an import from new YNAB makes the ones before it (import/nynab.ts loanCharges). `amount` is positive. */
export function loanCharge(offer: LoanOffer, amount = offer.amount): { add: Draft } {
  return {
    add: {
      accountId: offer.accountId,
      transferAccountId: null,
      date: offer.date,
      amount: -amount,
      payee: { id: null, name: 'Interest' },
      categoryId: null,
      memo: offer.escrow ? 'Interest and escrow' : '',
      cleared: offer.cleared,
      flag: null,
    },
  };
}

/** What both views say about a loan, so the phone and desktop say the same thing. */
export const LOAN_WORDS = {
  title: 'Loan',
  kind: {
    mortgage: 'Mortgage',
    auto: 'Auto loan',
    student: 'Student loan',
    personal: 'Personal loan',
    medical: 'Medical debt',
    other: 'Other debt',
  } satisfies Record<LoanKind, string>,
  rate: 'Interest rate (%)',
  payment: 'Minimum payment',
  escrow: 'Escrow',
  extra: 'Extra each month',
  once: 'One-time extra next month',
  target: 'Paid off by',
  payEach: 'Pay each month',
  overMinimum: 'Over the minimum',
  minimumEnough: 'The minimum payment gets there.',
  pastTarget: 'Pick a month after this one.',
  chart: 'Projected balance',
  onTrack: 'Current',
  whatIf: 'With extra',
  paidOff: 'Paid off',
  left: 'Time left',
  interest: 'Interest to pay',
  never: 'Never, at this payment: it doesn’t cover the interest.',
  noTerms: 'Add the loan’s interest rate and minimum payment to see when it’s paid off.',
  /** The charge offered for a payment, as its amount is labelled: "Interest and escrow". */
  charge: (escrow: boolean) => (escrow ? 'Interest and escrow' : 'Interest'),
  addCharge: 'Add',
  /** A toast's offer of it, its amount after: "Add interest to Auto Loan?" */
  offerCharge: (escrow: boolean, account: string) => `Add interest${escrow ? ' and escrow' : ''} to ${account}?`,
  /** Why it is offered: "Not recorded for your payment on December 1." */
  notRecorded: (day: string, dates: string) =>
    `Not recorded for your payment on ${new Intl.DateTimeFormat(dates, { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(Date.parse(day))}.`,
  moreCharges: (n: number) => `${n} more payment${n === 1 ? '' : 's'} after it.`,
  /** What an extra payment saves: "Saves $1,234.00 in interest and 2 years 3 months." */
  saves: (interest: string, months: number) => `Saves ${interest} in interest and ${duration(months)}.`,
  /** "2 years 3 months", "5 months". */
  duration: (months: number) => duration(months),
} as const;

function duration(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [y ? part(y, 'year') : '', m || !y ? part(m, 'month') : ''].filter(Boolean).join(' ');
}
