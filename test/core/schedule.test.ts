import { describe, expect, it, test } from 'vitest';
import type { Entity } from '../../src/engine/core/entity';
import {
  dueOccurrences,
  enteredId,
  FREQUENCIES,
  FREQUENCY_NAMES,
  isFrequency,
  loadedStartDay,
  nextOccurrence,
  occurrencesInRange,
  previousOccurrence,
  recurrenceOf,
  startDayOf,
  upcoming,
  type Frequency,
  type Recurrence,
} from '../../src/engine/core/schedule';

const schedule = (frequency: Frequency, date: string, startDay = 0): Recurrence => ({ frequency, date, startDay });

describe('frequencies', () => {
  it('has the stored names in order, with the words shown', () => {
    expect(FREQUENCIES.map((f) => [f, FREQUENCY_NAMES[f]])).toEqual([
      ['Once', 'Once'],
      ['Daily', 'Daily'],
      ['Weekly', 'Weekly'],
      ['EveryOtherWeek', 'Every other week'],
      ['TwiceAMonth', 'Twice a month'],
      ['Every4Weeks', 'Every 4 weeks'],
      ['Monthly', 'Monthly'],
      ['EveryOtherMonth', 'Every other month'],
      ['Every3Months', 'Every 3 months'],
      ['Every4Months', 'Every 4 months'],
      ['TwiceAYear', 'Twice a year'],
      ['Yearly', 'Yearly'],
      ['EveryOtherYear', 'Every other year'],
    ]);
  });

  it('knows its own names only', () => {
    expect(FREQUENCIES.every(isFrequency)).toBe(true);
    for (const other of ['weekly', 'Every other week', 'toString', '', null, undefined, 1])
      expect(isFrequency(other)).toBe(false);
  });
});

describe('the next date and the one before', () => {
  test.each<[Frequency, string, string, string]>([
    ['Once', '2026-01-15', '2026-01-15', '2026-01-15'],
    ['Daily', '2025-12-31', '2026-01-01', '2025-12-30'],
    ['Weekly', '2026-03-05', '2026-03-12', '2026-02-26'],
    ['EveryOtherWeek', '2026-01-10', '2026-01-24', '2025-12-27'],
    ['Every4Weeks', '2024-02-10', '2024-03-09', '2024-01-13'],
    ['Monthly', '2026-01-15', '2026-02-15', '2025-12-15'],
    ['EveryOtherMonth', '2026-01-15', '2026-03-15', '2025-11-15'],
    ['Every3Months', '2026-01-15', '2026-04-15', '2025-10-15'],
    ['Every4Months', '2026-01-15', '2026-05-15', '2025-09-15'],
    ['TwiceAYear', '2026-01-15', '2026-07-15', '2025-07-15'],
    ['Yearly', '2026-01-15', '2027-01-15', '2025-01-15'],
    ['EveryOtherYear', '2026-01-15', '2028-01-15', '2024-01-15'],
  ])('%s from %s goes to %s, and back to %s', (frequency, date, next, previous) => {
    expect(nextOccurrence(frequency, date, 0)).toBe(next);
    expect(previousOccurrence(frequency, date, 0)).toBe(previous);
  });

  it('takes the last day of a month too short for it, both ways', () => {
    expect(nextOccurrence('Monthly', '2026-01-31', 0)).toBe('2026-02-28');
    expect(nextOccurrence('Monthly', '2024-01-31', 0)).toBe('2024-02-29');
    expect(previousOccurrence('Monthly', '2026-05-31', 0)).toBe('2026-04-30');
    expect(nextOccurrence('TwiceAYear', '2026-08-31', 0)).toBe('2027-02-28');
  });

  it('does not get a lost day back', () => {
    expect(upcoming(schedule('Monthly', '2026-01-31'), 3)).toEqual(['2026-01-31', '2026-02-28', '2026-03-28']);
  });

  it('moves 29 February to 1 March in a year without one', () => {
    expect(nextOccurrence('Yearly', '2024-02-29', 0)).toBe('2025-03-01');
    expect(previousOccurrence('Yearly', '2024-02-29', 0)).toBe('2023-03-01');
    expect(nextOccurrence('EveryOtherYear', '2024-02-29', 0)).toBe('2026-03-01');
    expect(nextOccurrence('Yearly', '2025-03-01', 0)).toBe('2026-03-01');
  });
});

describe('twice a month', () => {
  test.each([
    ['from the start day to the second date', '2026-01-05', 5, '2026-01-20'],
    ['from the second date to the start day of the next month', '2026-01-20', 5, '2026-02-05'],
    ['from any other date to the start day of the next month', '2026-01-09', 5, '2026-02-05'],
    ["the month's last day when 15 days later is in the next month", '2026-02-14', 14, '2026-02-28'],
    ['the same in a leap year', '2024-02-15', 15, '2024-02-29'],
    ['the 31st, from a start day of 16', '2026-01-16', 16, '2026-01-31'],
    ['the 30th, in a month of 30 days', '2026-04-16', 16, '2026-04-30'],
    ['over the end of the year', '2026-12-16', 1, '2027-01-01'],
  ])('next: %s', (_, date, startDay, next) => {
    expect(nextOccurrence('TwiceAMonth', date, startDay)).toBe(next);
  });

  test.each([
    ['from the start day to the second date of the month before', '2026-04-05', 5, '2026-03-20'],
    ["the month before's last day when it is short", '2026-03-15', 15, '2026-02-28'],
    ['from a January start day always to 31 December', '2026-01-05', 5, '2025-12-31'],
    ['from the second date to the start day', '2026-04-20', 5, '2026-04-05'],
    ['from any other date to the start day, in January too', '2026-01-20', 5, '2026-01-05'],
  ])('previous: %s', (_, date, startDay, previous) => {
    expect(previousOccurrence('TwiceAMonth', date, startDay)).toBe(previous);
  });

  test.each([0, 13, 16, 28, 29, 31, 99])('always moves on, to real days, with a start day of %i', (startDay) => {
    const dates = upcoming(schedule('TwiceAMonth', '2026-02-28', startDay), 30);
    for (const [i, date] of dates.slice(1).entries()) expect(date > dates[i]).toBe(true);
    for (const date of dates) expect(new Date(date).toISOString().slice(0, 10)).toBe(date);
    let back = '2026-02-28';
    for (let i = 0; i < 30; i++) {
      const before = previousOccurrence('TwiceAMonth', back, startDay);
      expect(before < back).toBe(true);
      back = before;
    }
  });
});

describe('start day', () => {
  it('is worked out from a newly chosen date, for twice a month only', () => {
    expect(startDayOf('Monthly', '2026-01-20')).toBe(0);
    expect(['01', '15', '16', '30', '31'].map((d) => startDayOf('TwiceAMonth', `2026-01-${d}`))).toEqual([
      1, 15, 1, 15, 16,
    ]);
  });

  it('is the stored number, or 0, when not twice a month', () => {
    expect(loadedStartDay('Monthly', '2026-01-20', 7)).toBe(7);
    for (const stored of [undefined, null, '7', NaN]) expect(loadedStartDay('Monthly', '2026-01-20', stored)).toBe(0);
  });

  test.each([
    ['the day itself', '2026-01-10', 10, 10],
    ['15 days before the day', '2026-01-25', 10, 10],
    ['16, on the 31st', '2026-01-31', 16, 16],
    ['another day', '2026-01-10', 9, 10],
    ['a day over 15 itself', '2026-01-20', 20, 5],
    ['the date less 15, for a day up to 15', '2026-01-15', 0, 15],
    ['13 at the end of February', '2026-02-28', 13, 13],
    ['15 at the end of February', '2026-02-28', 15, 15],
    ['14 on 29 February', '2024-02-29', 14, 14],
    ['12 at the end of February', '2026-02-28', 12, 13],
    ['15 on the 28th of another month', '2026-03-28', 15, 13],
    ['15 on 27 February', '2026-02-27', 15, 12],
    ['nothing', '2026-02-28', undefined, 13],
    ['0', '2026-01-25', 0, 10],
    ['text', '2026-02-28', '15', 13],
  ])('stored twice a month: %s', (_, date, stored, loaded) => {
    expect(loadedStartDay('TwiceAMonth', date, stored)).toBe(loaded);
  });
});

describe('reading a stored schedule', () => {
  const entity = (fields: object): Entity => ({ entityId: 'S1', entityType: 'scheduledTransaction', ...fields });

  it('reads the date, frequency and start day', () => {
    expect(recurrenceOf(entity({ frequency: 'TwiceAMonth', date: '2026-02-28', twiceAMonthStartDay: 15 }))).toEqual({
      frequency: 'TwiceAMonth',
      date: '2026-02-28',
      startDay: 15,
    });
    expect(recurrenceOf(entity({ frequency: 'Weekly', date: '2026-02-28' }))).toEqual({
      frequency: 'Weekly',
      date: '2026-02-28',
      startDay: 0,
    });
  });

  test.each([
    ['an unknown frequency', { frequency: 'Hourly', date: '2026-01-01' }],
    ['no frequency', { date: '2026-01-01' }],
    ['no date', { frequency: 'Weekly' }],
    ['a date that is not text', { frequency: 'Weekly', date: 20260101 }],
    ['a date of another form', { frequency: 'Weekly', date: '1/1/2026' }],
    ['a date with a time', { frequency: 'Weekly', date: '2026-01-01T00:00:00' }],
    ['a date with a line end', { frequency: 'Weekly', date: '2026-01-01\n' }],
  ])('gives null for %s', (_, fields) => {
    expect(recurrenceOf(entity(fields))).toBeNull();
  });
});

describe('counting', () => {
  test.each<[string, Recurrence, string, string, number]>([
    ['once, on the first day', schedule('Once', '2026-01-01'), '2026-01-01', '2026-01-31', 1],
    ['once, on the last day', schedule('Once', '2026-01-31'), '2026-01-01', '2026-01-31', 1],
    ['once, before', schedule('Once', '2025-12-31'), '2026-01-01', '2026-01-31', 0],
    ['once, after', schedule('Once', '2026-02-01'), '2026-01-01', '2026-01-31', 0],
    ['none when it starts after the end', schedule('Daily', '2026-02-01'), '2026-01-01', '2026-01-31', 0],
    ['dates before its own', schedule('Weekly', '2026-01-29'), '2026-01-01', '2026-01-31', 5],
    ['its own date on the start', schedule('Weekly', '2026-01-01'), '2026-01-01', '2026-01-29', 5],
    ['stepping back to between two dates', schedule('Weekly', '2026-01-20'), '2026-01-01', '2026-01-31', 4],
    ['stepping forward onto the start', schedule('Monthly', '2025-11-01'), '2026-01-01', '2026-02-01', 2],
    ['stepping forward past the start', schedule('Monthly', '2025-11-15'), '2026-01-01', '2026-01-31', 1],
    ['stepping forward past the end', schedule('Yearly', '2025-11-15'), '2026-01-01', '2026-01-31', 0],
    ['twice a month', schedule('TwiceAMonth', '2026-03-20', 5), '2026-03-01', '2026-03-31', 2],
    // Back from 31 March is 28 February, and forward again 28 March, so April's is the 28th, not the 30th.
    ['the days found by stepping back and forward', schedule('Monthly', '2026-03-31'), '2026-03-01', '2026-04-28', 2],
    // The rule as written: back to 1 December, forward to 16 December, counted though before the start.
    ['a first date short of the start', schedule('TwiceAMonth', '2026-01-01', 1), '2025-12-20', '2026-01-10', 2],
  ])('%s', (_, s, start, end, count) => {
    expect(occurrencesInRange(s, start, end)).toBe(count);
  });
});

describe('due and upcoming', () => {
  it('gives every date up to and including the day, and the first after', () => {
    expect(dueOccurrences(schedule('Weekly', '2026-01-01'), '2026-01-15')).toEqual({
      dates: ['2026-01-01', '2026-01-08', '2026-01-15'],
      next: '2026-01-22',
    });
    expect(dueOccurrences(schedule('Weekly', '2026-01-16'), '2026-01-15')).toEqual({ dates: [], next: '2026-01-16' });
  });

  it('has nothing after a schedule that happens once', () => {
    expect(dueOccurrences(schedule('Once', '2026-01-15'), '2026-01-15')).toEqual({ dates: ['2026-01-15'], next: null });
    expect(dueOccurrences(schedule('Once', '2026-01-16'), '2026-01-15')).toEqual({ dates: [], next: '2026-01-16' });
  });

  it('gives as many upcoming dates as asked for, its own at least', () => {
    expect(upcoming(schedule('TwiceAMonth', '2026-01-20', 5), 3)).toEqual(['2026-01-20', '2026-02-05', '2026-02-20']);
    expect(upcoming(schedule('Daily', '2026-01-20'), 0)).toEqual(['2026-01-20']);
    expect(upcoming(schedule('Once', '2026-01-20'), 5)).toEqual(['2026-01-20']);
  });
});

it('numbers the entered transaction with the first id not taken', () => {
  expect(enteredId('S1', '2026-01-20', () => false)).toBe('S1_2026-01-20_0');
  const taken = new Set(['S1_2026-01-20_0', 'S1_2026-01-20_1', 'S1_2026-01-20_3']);
  expect(enteredId('S1', '2026-01-20', (id) => taken.has(id))).toBe('S1_2026-01-20_2');
});
