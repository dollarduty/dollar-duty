// The loan panel's what-ifs (desktop/accounts/LoanPanel.tsx): a one-time extra payment, what to pay to be done by a
// month, and the projected balances its chart draws. Made-up loans.
import { describe, expect, it } from 'vitest';
import { loanPaymentBy, loanPlan } from '../../src/engine/budget/plan';
import type { LoanTerms } from '../../src/engine/budget/model';
import { paymentFor, payoff } from '../../src/engine/core/loans';

const terms = (rate: number, payment: number, escrow = 0): LoanTerms => ({
  kind: 'other',
  rates: { '2026-01-01': rate },
  payments: { '2026-01-01': payment },
  escrow: { '2026-01-01': escrow },
});
const TODAY = '2026-12-15';

describe('loan what-ifs', () => {
  it('leaves a plain loan’s figures as they were, and gives its balances', () => {
    const plan = loanPlan(terms(6, 1199.11), -200_000, TODAY, 0, 2);
    // As the existing payoff had them before what-ifs were added.
    expect(plan.base).toEqual({ months: 360, paidOff: '2056-12', interest: 231_670.8 });
    expect(plan.withExtra).toEqual(plan.base);
    expect(plan.balances.withExtra).toBeNull();
    expect(plan.balances.base).toHaveLength(361);
    expect(plan.balances.base![0]).toBe(200_000);
    expect(plan.balances.base![1]).toBe(199_800.89);
    expect(plan.balances.base![360]).toBe(0);
  });

  it('a one-time extra, paid next month, shortens the loan and cuts interest', () => {
    const plan = loanPlan(terms(6, 1199.11), -200_000, TODAY, 0, 2, 10_000);
    expect(plan.balances.withExtra![1]).toBe(189_800.89);
    expect(plan.withExtra.months!).toBeLessThan(plan.base.months!);
    expect(plan.withExtra.interest!).toBeLessThan(plan.base.interest!);
    expect(plan.saved!.months).toBe(plan.base.months! - plan.withExtra.months!);
  });

  it('a one-time extra can rescue a payment too small on its own', () => {
    expect(payoff(100_000_00, 12, 900_00, 0, 0, '2026-01').months).toBeNull();
    expect(payoff(100_000_00, 12, 900_00, 0, 0, '2026-01', 50_000_00).months).toBeGreaterThan(0);
  });

  it('the target-date payment round-trips: it gets there, a cent less does not', () => {
    for (const [owed, rate, escrow, months, once] of [
      [200_000_00, 6, 0, 120, 0],
      [15_000_00, 7.5, 50_00, 24, 1_000_00],
      [1_000_00, 0, 0, 3, 0],
      [500_000, 9, 0, 18, 0],
    ]) {
      const pay = paymentFor(owed, rate, escrow, months, once)!;
      expect(payoff(owed, rate, pay, escrow, 0, '2026-12', once).months!).toBeLessThanOrEqual(months);
      const less = payoff(owed, rate, pay - 1, escrow, 0, '2026-12', once).months;
      expect(less === null || less > months).toBe(true);
    }
  });

  it('says what to pay each month by a target month, escrow included', () => {
    expect(loanPaymentBy(terms(0, 100, 20), -1_200, TODAY, '2027-06', 2)).toEqual({ payment: 220, extra: 120 });
    // The minimum already gets there.
    expect(loanPaymentBy(terms(0, 100), -200, TODAY, '2027-12', 2)).toEqual({ payment: 100, extra: 0 });
    // A currency with no decimals pays whole units.
    expect(loanPaymentBy(terms(0, 100), -1_000, TODAY, '2027-03', 0)).toEqual({ payment: 334, extra: 234 });
  });

  it('has no payment for this month or a past one', () => {
    expect(loanPaymentBy(terms(6, 100), -1_000, TODAY, '2026-12', 2)).toBeNull();
    expect(loanPaymentBy(terms(6, 100), -1_000, TODAY, '2025-01', 2)).toBeNull();
  });

  it('a payment that never pays off ends, with nothing to draw', () => {
    const plan = loanPlan(terms(12, 1_200, 300), -100_000, TODAY, 0, 2);
    expect(plan.base.months).toBeNull();
    expect(plan.balances.base).toBeNull();
    const series: number[] = [];
    payoff(100_000_00, 12, 1_000_00, 0, 1, '2026-01', 0, series);
    expect(series.length).toBeLessThanOrEqual(1201);
  });
});
