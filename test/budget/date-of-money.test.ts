// Date of Money (src/engine/budget/view/age-of-money.ts): the day the money being spent is dated, today less Age of Money.
// Toolkit for YNAB's Date of Money tooltip shows the same date (budget/date-of-money/index.js).
import { describe, expect, it } from 'vitest';
import { ageMeasuredOn, dateOfMoney } from '../../src/engine/budget/view';

describe('Date of Money', () => {
  it('is the age in days before today, across months, years and leap days', () => {
    expect(dateOfMoney('2026-01-11', 10)).toBe('2026-01-01');
    expect(dateOfMoney('2026-03-01', 1)).toBe('2026-02-28');
    expect(dateOfMoney('2028-03-01', 1)).toBe('2028-02-29');
    expect(dateOfMoney('2026-01-01', 1)).toBe('2025-12-31');
    expect(dateOfMoney('2026-12-19', 0)).toBe('2026-12-19');
  });

  it('rounds a fractional age to a whole day, and has no date without a finite age or a real day', () => {
    expect(dateOfMoney('2026-01-11', 10.4)).toBe('2026-01-01');
    expect(dateOfMoney('2026-01-11', 10.6)).toBe('2025-12-31');
    expect(dateOfMoney('2026-01-11', null)).toBeNull();
    expect(dateOfMoney('2026-01-11', Number.NaN)).toBeNull();
    expect(dateOfMoney('2026-01-11', Number.POSITIVE_INFINITY)).toBeNull();
    expect(dateOfMoney('not-a-day', 10)).toBeNull();
  });
});

describe('ageMeasuredOn', () => {
  it('counts a past month back from its last day, since its age is the age at its end', () => {
    expect(ageMeasuredOn('2025-03', '2026-12-19')).toBe('2025-03-31');
    expect(dateOfMoney(ageMeasuredOn('2025-03', '2026-12-19'), 20)).toBe('2025-03-11');
    expect(ageMeasuredOn('2028-02', '2028-12-01')).toBe('2028-02-29');
  });

  it('counts the running month back from today', () => {
    expect(ageMeasuredOn('2026-12', '2026-12-19')).toBe('2026-12-19');
    expect(ageMeasuredOn('2027-01', '2026-12-19')).toBe('2026-12-19');
  });
});
