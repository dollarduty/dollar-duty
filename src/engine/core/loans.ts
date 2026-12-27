// A loan's terms and its payoff: new YNAB's loan details (interest rate, minimum payment, escrow), kept beside the budget
// (sync/entries-file.ts), never in YNAB 4's files, what paying it off takes, and which payments have no interest recorded.
// Nothing here changes a money figure: the payoff is a projection from the account's balance, and a missing charge is only
// offered.
//
// The payoff is the standard monthly amortization, as loan calculators (Bankrate's, the CFPB's) and new YNAB's Loan
// Planner work it: each month a twelfth of the yearly rate is charged on what is owed, rounded to the currency's smallest
// unit, and the payment less escrow pays that interest first and the rest off what is owed. YNAB's API gives no payoff
// figures, so test/budget/loans.test.ts checks this against the closed-form amortization formula instead.

import { addMonths } from './months';

export const LOAN_KINDS = ['mortgage', 'auto', 'student', 'personal', 'medical', 'other'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];

/** A value as it changed over time: by the day (yyyy-mm-dd) it took effect, as new YNAB's API keeps loan details. */
export type Dated = Record<string, number>;

export interface LoanTerms {
  kind: LoanKind;
  /** The yearly interest rate, in percent (6.5 for 6.5%). */
  rates: Dated;
  /** The minimum monthly payment, in money (not the currency's units), escrow included. */
  payments: Dated;
  /** The part of each payment that goes to escrow (taxes, insurance), in money; never pays off the loan. */
  escrow: Dated;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function dated(v: unknown): Dated {
  const out: Dated = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [day, n] of Object.entries(v))
    if (DAY.test(day) && typeof n === 'number' && Number.isFinite(n) && n >= 0) out[day] = n;
  return out;
}

/** Loan terms as kept beside the budget, or null for a value this version can't read. */
export function parseLoan(v: unknown): LoanTerms | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const kind = LOAN_KINDS.includes(o.kind as LoanKind) ? (o.kind as LoanKind) : 'other';
  return { kind, rates: dated(o.rates), payments: dated(o.payments), escrow: dated(o.escrow) };
}

/** The value in effect on `day`: the latest that took effect by then (the earliest when all are later), or 0 when none. */
export function onDay(d: Dated, day: string): number {
  const days = Object.keys(d).sort();
  if (!days.length) return 0;
  const by = days.filter((k) => k <= day);
  return d[by.length ? by[by.length - 1] : days[0]];
}

/** `d` with `value` taking effect on `day`, an earlier change on the same day replaced. Unchanged when it is already the value in effect (0 when none is set). */
export function setOnDay(d: Dated, day: string, value: number): Dated {
  if (onDay(d, day) === value) return d;
  return { ...d, [day]: value };
}

export interface Payoff {
  /** Monthly payments left, the last one included; null when the payment never pays it off. */
  months: number | null;
  /** yyyy-mm of the last payment; null when never paid off. */
  paidOff: string | null;
  /** Interest still to pay, in the currency's units; null when never paid off. */
  interest: number | null;
}

/** Beyond this many months (100 years) a loan is taken as never paid off. */
const LIMIT = 1200;

/**
 * Paying off `owed` (the currency's units, what is owed now, positive) at `rate` percent a year with a monthly `payment`
 * that includes `escrow`, plus `extra` a month, the first payment in the month after `month` (yyyy-mm). `once` is paid
 * on top of that first payment. `balances`, when given, is filled with what is owed now and after each month (cut short
 * where the loan is found never to be paid off).
 */
export function payoff(
  owed: number,
  rate: number,
  payment: number,
  escrow: number,
  extra: number,
  month: string,
  once = 0,
  balances?: number[],
): Payoff {
  balances?.push(Math.max(0, owed));
  if (owed <= 0) return { months: 0, paidOff: month, interest: 0 };
  const toLoan = payment - escrow + extra;
  const r = rate / 1200;
  const never = { months: null, paidOff: null, interest: null };
  // With nothing extra in the first month, a payment that doesn't cover its interest never will.
  if (once <= 0 && toLoan <= Math.round(owed * r)) return never;
  let balance = owed;
  let interest = 0;
  for (let n = 1; n <= LIMIT; n++) {
    const charged = Math.round(balance * r);
    interest += charged;
    balance += charged;
    balance -= Math.min(balance, n === 1 ? toLoan + once : toLoan);
    balances?.push(balance);
    if (balance === 0) return { months: n, paidOff: addMonths(month, n), interest };
    if (toLoan <= Math.round(balance * r)) return never;
  }
  return never;
}

/**
 * The smallest monthly payment (escrow included, in units) that pays `owed` off in `months` payments or fewer, `once`
 * paid on top of the first: searched with payoff() itself, so the two agree. Null when there is no month to pay in.
 */
export function paymentFor(owed: number, rate: number, escrow: number, months: number, once = 0): number | null {
  if (months < 1) return null;
  const by = Math.min(months, LIMIT);
  const enough = (payment: number) => {
    const p = payoff(owed, rate, payment, escrow, 0, '2000-01', once);
    return p.months !== null && p.months <= by;
  };
  let low = 0;
  // Pays all of it in the first month.
  let high = escrow + owed + Math.round((owed * rate) / 1200);
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (enough(mid)) high = mid;
    else low = mid + 1;
  }
  return high;
}

/** A transaction on a loan's account, as much of it as working its interest takes. Amounts in the currency's units. */
export interface LoanRow {
  id: string;
  /** yyyy-mm-dd */
  date: string;
  /** Positive for what pays the loan. */
  amount: number;
  /** A payment: money in from another account. A charge: interest, escrow, a fee or a balance adjustment. Anything else changes only what is owed. */
  kind: 'payment' | 'charge' | 'other';
}

/** A payment to a loan with no interest recorded for it, and the charge new YNAB would make. */
export interface MissingCharge {
  /** The payment's transaction. */
  payment: string;
  date: string;
  /** Positive, in the currency's units. */
  amount: number;
}

const DAY_MS = 86_400_000;
const daysFrom = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY_MS;
/** A charge further than this from any payment belongs to none. */
const NEAR = 31;

/**
 * The payments that still need their interest and escrow, oldest first. New YNAB charges a loan as its payment comes in
 * (import/nynab.ts loanCharges): a twelfth of the yearly rate on what is owed then, rounded, and the escrow, never more
 * than the payment. A month is charged once: a second payment in it takes only what the first was too small for.
 *
 * `rows` is the account's register, any order; `owedAfter` what is owed once all of them are counted. With `more` older
 * rows left out, the oldest month here is skipped, as its first payment may be among them. Not asked for:
 * - payments before the terms took effect, or after `today`;
 * - payments up to the last charge: whoever recorded it (an import's one charge for the whole, a balance adjustment)
 *   had the balance right by then;
 * - a payment whose interest is recorded near it, on whichever day the lender dates it.
 */
export function missingCharges(
  terms: LoanTerms,
  rows: readonly LoanRow[],
  owedAfter: number,
  today: string,
  digits: number,
  more = false,
): MissingCharge[] {
  const scale = 10 ** digits;
  const starts = [...Object.keys(terms.rates), ...Object.keys(terms.escrow)].sort()[0];
  if (!starts) return [];
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const payments = sorted.filter((r) => r.kind === 'payment' && r.amount > 0);
  const charges = sorted.filter((r) => r.kind === 'charge');
  const lastCharge = charges.filter((c) => c.date <= today).pop()?.date ?? '';

  // Each charge goes to the payment nearest it: the one on or before it, on a tie.
  const chargedFor = new Map<string, number>();
  for (const c of charges) {
    let near: LoanRow | null = null;
    for (const p of payments)
      if (!near || Math.abs(daysFrom(p.date, c.date)) < Math.abs(daysFrom(near.date, c.date))) near = p;
    if (near && Math.abs(daysFrom(near.date, c.date)) <= NEAR)
      chargedFor.set(near.id, (chargedFor.get(near.id) ?? 0) - c.amount);
  }

  const months = new Map<string, LoanRow[]>();
  for (const p of payments) months.set(p.date.slice(0, 7), [...(months.get(p.date.slice(0, 7)) ?? []), p]);
  const oldest = more ? sorted[0]?.date.slice(0, 7) : null;
  const missing: MissingCharge[] = [];
  for (const [month, own] of months) {
    if (month === oldest) continue;
    const { date } = own[0];
    // What is owed as the month's first payment comes in: that day's new borrowing counts, its payments and charges don't.
    const owed =
      owedAfter +
      sorted.reduce(
        (n, r) => (r.date > date || (r.date === date && (r.kind !== 'other' || r.amount > 0)) ? n + r.amount : n),
        0,
      );
    if (owed <= 0) continue;
    const due = Math.round((owed * onDay(terms.rates, date)) / 1200) + Math.round(onDay(terms.escrow, date) * scale);
    let taken = 0;
    let charged = 0;
    for (const p of own) {
      const amount = Math.min(p.amount, due - Math.max(taken, charged));
      taken += Math.min(p.amount, due - taken);
      charged += chargedFor.get(p.id) ?? 0;
      if (amount > 0 && !chargedFor.has(p.id) && p.date > lastCharge && p.date >= starts && p.date <= today)
        missing.push({ payment: p.id, date: p.date, amount });
    }
  }
  return missing;
}
