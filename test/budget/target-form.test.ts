// A target's editor (engine/edit/target-form.ts), desktop's inspector and the phone's alike: each choice it offers makes the target new YNAB makes for
// it (the same goal_* shape the import reads, so test/budget/targets.test.ts's maths applies), reads back into the same
// choice, and says what is missing instead of saving half a target. A target says what it asks in the same words on the
// phone and desktop (engine/budget/plan/targets.ts describeTarget).
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import type { Target } from '../../src/engine/core/targets';
import { describeTarget } from '../../src/engine/budget/plan';
import { formOf, targetOf, type TargetForm } from '../../src/engine/edit';

const usd = currencyOf('en_US', 'USD', 'en_US');
const TODAY = '2026-11-22';
const blank = formOf(undefined, usd);
const made = (f: Partial<TargetForm>) => targetOf({ ...blank, ...f }, undefined, TODAY, usd);

describe('the target editor', () => {
  it('starts as a monthly "set aside another" with nothing typed', () => {
    expect(blank).toMatchObject({ every: 'month', amount: '', whole: true });
    expect(made({})).toEqual({ problem: 'Type how much the target needs.' });
  });

  it('makes each kind of target as nYNAB does', () => {
    const base = {
      amount: 0,
      cadence: 0,
      cadenceFrequency: 1,
      day: null,
      wholeAmount: true,
      targetMonth: null,
      created: TODAY,
      snoozed: null,
    };
    expect(made({ every: 'month', amount: '150' })).toEqual({ ...base, type: 'NEED', amount: 150, cadence: 1 });
    expect(made({ every: 'week', amount: '25', weekday: 6, whole: false })).toEqual({
      ...base,
      type: 'NEED',
      amount: 25,
      cadence: 2,
      day: 6,
      wholeAmount: false,
    });
    expect(made({ every: 'months', amount: '300', months: 3, due: '2027-02', whole: false })).toEqual({
      ...base,
      type: 'NEED',
      amount: 300,
      cadence: 1,
      cadenceFrequency: 3,
      targetMonth: '2027-02',
      wholeAmount: false,
    });
    expect(made({ every: 'year', amount: '1,200', due: '2027-03' })).toEqual({
      ...base,
      type: 'NEED',
      amount: 1200,
      cadence: 13,
      targetMonth: '2027-03',
    });
    expect(made({ every: 'once', amount: '500', due: '2027-06' })).toEqual({
      ...base,
      type: 'NEED',
      amount: 500,
      targetMonth: '2027-06',
    });
    expect(made({ every: 'balance', amount: '1000', due: '' })).toEqual({ ...base, type: 'TB', amount: 1000 });
    expect(made({ every: 'balance', amount: '1000', due: '2027-12' })).toEqual({
      ...base,
      type: 'TBD',
      amount: 1000,
      targetMonth: '2027-12',
    });
    expect(made({ every: 'save', amount: '50' })).toEqual({ ...base, type: 'MF', amount: 50, cadence: 1 });
  });

  it('asks for a due month where the target needs one', () => {
    for (const every of ['months', 'year', 'once'] as const)
      expect(made({ every, amount: '10', due: '' })).toEqual({ problem: 'Choose the month it is due.' });
  });

  it('refuses what isn’t an amount', () => {
    expect(made({ amount: 'ten' })).toEqual({ problem: 'Type how much the target needs.' });
    expect(made({ amount: '0' })).toEqual({ problem: 'Type how much the target needs.' });
  });

  it('reads every target back into the choice that made it', () => {
    for (const f of [
      { every: 'month', amount: '150.00' },
      { every: 'week', amount: '25.00', weekday: 6, whole: false },
      { every: 'months', amount: '300.00', months: 3, due: '2027-02', whole: false },
      { every: 'year', amount: '1200.00', due: '2027-03' },
      { every: 'once', amount: '500.00', due: '2027-06' },
      { every: 'balance', amount: '1000.00', due: '2027-12' },
      { every: 'save', amount: '50.00' },
    ] as Partial<TargetForm>[]) {
      const t = made(f) as Target;
      expect(formOf(t, usd)).toMatchObject(f);
    }
  });

  it('keeps an edited target’s creation month and its snooze, and a loan’s payment stays a loan’s payment', () => {
    const before: Target = {
      type: 'DEBT',
      amount: 200,
      cadence: 1,
      cadenceFrequency: 1,
      day: null,
      wholeAmount: true,
      targetMonth: null,
      created: '2026-11-01',
      snoozed: '2026-11',
    };
    const form = formOf(before, usd);
    expect(form.every).toBe('debt');
    expect(targetOf({ ...form, amount: '250' }, before, TODAY, usd)).toEqual({ ...before, amount: 250 });
  });
});

describe('what a target asks, in words', () => {
  const words = (t: Target) =>
    describeTarget(
      t,
      (n) => usd.format(n),
      (m) => ({ '2027-02': 'February 2027', '2027-03': 'March 2027', '2027-12': 'December 2027' })[m] ?? m,
    );
  const of = (f: Partial<TargetForm>) => words(made(f) as Target);
  it('reads as nYNAB’s do', () => {
    expect(of({ every: 'month', amount: '150' })).toBe('Set aside another $150.00 each month');
    expect(of({ every: 'week', amount: '25', weekday: 6, whole: false })).toBe(
      'Refill up to $25.00 each week, by Saturday',
    );
    expect(of({ every: 'months', amount: '300', months: 3, due: '2027-02', whole: false })).toBe(
      'Refill up to $300.00 every 3 months, next by February 2027',
    );
    expect(of({ every: 'year', amount: '1200', due: '2027-03' })).toBe(
      'Set aside another $1,200.00 each year, next by March 2027',
    );
    expect(of({ every: 'once', amount: '500', due: '2027-02' })).toBe('Set aside $500.00 by February 2027');
    expect(of({ every: 'balance', amount: '1000', due: '' })).toBe('Have a balance of $1,000.00');
    expect(of({ every: 'balance', amount: '1000', due: '2027-12' })).toBe(
      'Have a balance of $1,000.00 by December 2027',
    );
    expect(of({ every: 'save', amount: '50' })).toBe('Assign $50.00 each month');
  });
});
