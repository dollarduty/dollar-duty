// Loan payoff (core/loans.ts). YNAB's API has no payoff figures to check against, so these check the amortization
// against the closed-form formula, n = -ln(1 - rB/P) / ln(1 + r), and textbook schedules.
import { describe, expect, it } from 'vitest';
import { onDay, parseLoan, payoff, setOnDay } from '../../src/engine/core/loans';

/** Months to pay off `b` at monthly rate `r` with payment `p`, by the formula. */
const formulaMonths = (b: number, r: number, p: number) => Math.ceil(-Math.log(1 - (r * b) / p) / Math.log(1 + r));

describe('payoff', () => {
  it('pays a 30-year $200,000 loan at 6% in 360 months, with the textbook interest', () => {
    // P = rB / (1 - (1+r)^-360) = $1,199.101, rounded up to the cent (rounded down leaves cents for a 361st month);
    // total interest $231,676.38 on the unrounded payment, within $10 once each month is rounded to the cent.
    const p = payoff(200_000_00, 6, 1_199_11, 0, 0, '2026-12');
    expect(p.months).toBe(360);
    expect(p.paidOff).toBe('2056-12');
    expect(Math.abs((p.interest ?? 0) - 231_676_38)).toBeLessThan(10_00);
  });

  it('agrees with the formula on months for several loans', () => {
    for (const [b, rate, pay] of [
      [25_000_00, 7.5, 500_00],
      [207_100_00, 6.5, 1_450_00],
      [4_850_00, 12, 200_00],
      [10_000_00, 3, 1_000_00],
    ]) {
      expect(payoff(b, rate, pay, 0, 0, '2026-01').months).toBe(formulaMonths(b, rate / 1200, pay));
    }
  });

  it('takes escrow out of the payment before it pays the loan', () => {
    expect(payoff(100_000_00, 5, 1_000_00, 300_00, 0, '2026-01')).toEqual(
      payoff(100_000_00, 5, 700_00, 0, 0, '2026-01'),
    );
  });

  it('an extra payment pays off sooner with less interest', () => {
    const base = payoff(200_000_00, 6, 1_199_11, 0, 0, '2026-12');
    const more = payoff(200_000_00, 6, 1_199_11, 0, 200_00, '2026-12');
    expect(more.months).toBe(formulaMonths(200_000_00, 0.005, 1_399_11));
    expect(more.months!).toBeLessThan(base.months!);
    expect(more.interest!).toBeLessThan(base.interest!);
  });

  it('a payment that does not cover the interest never pays it off', () => {
    expect(payoff(100_000_00, 12, 1_000_00, 0, 0, '2026-01')).toEqual({ months: null, paidOff: null, interest: null });
    expect(payoff(100_000_00, 6, 600_00, 200_00, 0, '2026-01').months).toBeNull();
  });

  it('a zero rate divides the balance by the payment', () => {
    expect(payoff(1_000_00, 0, 300_00, 0, 0, '2026-01')).toEqual({ months: 4, paidOff: '2026-05', interest: 0 });
  });

  it('nothing owed is already paid off', () => {
    expect(payoff(0, 6, 100_00, 0, 0, '2026-01')).toEqual({ months: 0, paidOff: '2026-01', interest: 0 });
  });
});

describe('loan terms', () => {
  it('reads the value in effect on a day', () => {
    const d = { '2026-01-01': 6, '2026-06-01': 5.5 };
    expect(onDay(d, '2026-03-15')).toBe(6);
    expect(onDay(d, '2026-07-01')).toBe(5.5);
    expect(onDay(d, '2025-12-01')).toBe(6);
    expect(onDay({}, '2026-01-01')).toBe(0);
  });

  it('sets a value from a day, leaving an unchanged one alone', () => {
    const d = { '2026-01-01': 6 };
    expect(setOnDay(d, '2026-03-01', 6)).toBe(d);
    expect(setOnDay(d, '2026-03-01', 5)).toEqual({ '2026-01-01': 6, '2026-03-01': 5 });
    expect(setOnDay({}, '2026-03-01', 0)).toEqual({});
    expect(setOnDay({}, '2026-03-01', 4)).toEqual({ '2026-03-01': 4 });
  });

  it('parses what it can and drops the rest', () => {
    expect(parseLoan({ kind: 'auto', rates: { '2026-01-01': 4, bad: 1 }, payments: { '2026-01-01': -1 } })).toEqual({
      kind: 'auto',
      rates: { '2026-01-01': 4 },
      payments: {},
      escrow: {},
    });
    expect(parseLoan({ kind: 'boat' })?.kind).toBe('other');
    expect(parseLoan(null)).toBeNull();
  });
});

describe('nYNAB import', () => {
  it('keeps a loan account’s rate, minimum payment and escrow, by day, in money and percent', async () => {
    const { nynabLoan } = await import('../../src/engine/import/nynab-loans');
    const account = {
      id: 'x',
      name: 'House',
      type: 'mortgage',
      on_budget: false,
      closed: false,
      balance: -100_000_000,
      cleared_balance: 0,
      uncleared_balance: 0,
      deleted: false,
    } as const;
    expect(
      nynabLoan({
        ...account,
        debt_interest_rates: { '2026-01-01': 6500 },
        debt_minimum_payments: { '2026-01-01': 1_450_000 },
        debt_escrow_amounts: { '2026-01-01': 300_000 },
      }),
    ).toEqual({
      kind: 'mortgage',
      rates: { '2026-01-01': 6.5 },
      payments: { '2026-01-01': 1450 },
      escrow: { '2026-01-01': 300 },
    });
    expect(nynabLoan({ ...account, type: 'autoLoan', debt_interest_rates: { '2026-01-01': 4000 } })?.kind).toBe('auto');
    expect(nynabLoan({ ...account, debt_interest_rates: {}, debt_minimum_payments: null })).toBeNull();
  });
});

describe('what both views share', () => {
  it('reads a typed rate the same on phone and desktop', async () => {
    const { typedRate } = await import('../../src/engine/budget/plan/loans');
    expect(typedRate('6.5')).toBe(6.5);
    expect(typedRate(' 6,5% ')).toBe(6.5);
    expect(typedRate('')).toBe(0);
    expect(typedRate('abc')).toBeNull();
    expect(typedRate('120')).toBeNull();
    expect(typedRate('-1')).toBeNull();
  });

  it('offers loan details on a loan account, or on any account that already has them', async () => {
    const { isLoanAccount } = await import('../../src/engine/budget/plan/loans');
    const terms = { kind: 'other' as const, rates: {}, payments: {}, escrow: {} };
    expect(isLoanAccount({ id: 'a', type: 'Mortgage' }, {})).toBe(true);
    expect(isLoanAccount({ id: 'a', type: 'OtherLiability' }, {})).toBe(true);
    expect(isLoanAccount({ id: 'a', type: 'Checking' }, {})).toBe(false);
    expect(isLoanAccount({ id: 'a', type: 'Checking' }, { a: terms })).toBe(true);
  });
});
