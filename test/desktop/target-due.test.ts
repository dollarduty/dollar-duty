// The desktop target editor's due month (model/target-due.ts): a new monthly target asks only for the day, keeping a
// month only where one is already set, and a yearly target asks only which month of the year.
import { describe, expect, it } from 'vitest';
import type { Target } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { formOf, targetOf } from '../../src/engine/edit';
import { dueFormToSave, dueMonthChoices } from '../../src/desktop/model/target-due';

const usd = currencyOf('en_US', 'USD', 'en_US');
const blank = formOf(undefined, usd);
const named = (form = blank, saved = blank, from = '2026-12') =>
  dueMonthChoices(form, saved, from, usd.dates, 'Choose a month');

describe('a target’s due month on desktop', () => {
  it('keeps a new monthly target from asking for, or saving, a due month', () => {
    const form = { ...blank, amount: '150', due: '2027-03' };
    expect(named(form).asked).toBe(false);
    expect(dueFormToSave(form, blank).due).toBe('');
    const target = targetOf(dueFormToSave(form, blank), undefined, '2026-12-10', usd) as Target;
    expect(target.targetMonth).toBeNull();
  });

  it('still asks a monthly target that has a due month for it', () => {
    const saved = { ...blank, amount: '150', due: '2027-02' };
    const form = { ...saved, due: '2027-05' };
    expect(named(form, saved).asked).toBe(true);
    expect(dueFormToSave(form, saved).due).toBe('2027-05');
  });

  it('offers a yearly target only the twelve month names, without years', () => {
    const form = { ...blank, every: 'year' as const, amount: '1200' };
    expect(named(form).options).toEqual([
      ['', 'Choose a month'],
      ['2026-12', 'December'],
      ['2027-01', 'January'],
      ['2027-02', 'February'],
      ['2027-03', 'March'],
      ['2027-04', 'April'],
      ['2027-05', 'May'],
      ['2027-06', 'June'],
      ['2027-07', 'July'],
      ['2027-08', 'August'],
      ['2027-09', 'September'],
      ['2027-10', 'October'],
      ['2027-11', 'November'],
    ]);
  });

  it('keeps a yearly target’s saved month chosen, showing a year only beyond the year ahead', () => {
    const form = { ...blank, every: 'year' as const, amount: '1200' };
    const past = named({ ...form, due: '2025-03' }).options;
    expect(past).toContainEqual(['2025-03', 'March']);
    expect(past).not.toContainEqual(['2027-03', 'March']);
    const ahead = named({ ...form, due: '2029-03' }).options;
    expect(ahead).toContainEqual(['2029-03', 'March 2029']);
    expect(ahead).toHaveLength(13);
  });

  it('names other due months with their year', () => {
    const form = { ...blank, every: 'months' as const, amount: '300' };
    const options = named(form).options;
    expect(options[0]).toEqual(['', 'Choose a month']);
    expect(options[1]).toEqual(['2026-12', 'December 2026']);
    expect(options).toHaveLength(38);
  });
});
