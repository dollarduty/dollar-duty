// Age of Money's presentation data: its windows, leading months without a figure and the slice and average the chart
// draws. Made-up days only, as every report test.
import { describe, expect, test } from 'vitest';
import { AGE_OF_MONEY_WORDS } from '../../src/engine/budget/view';
import {
  AGE_OF_MONEY_REPORT_WORDS,
  AGE_OF_MONEY_WINDOWS,
  ageOfMoneyReport,
  ageOfMoneySlice,
} from '../../src/engine/words/age-of-money-report';

const month = (n: number) => `2026-${String(n).padStart(2, '0')}`;
const months = (days: (number | null)[]) => days.map((d, i) => ({ month: month(i + 1), days: d }));

describe('age of money report data', () => {
  test('keeps months up to this one that have a figure, oldest first, and drops future months', () => {
    const report = ageOfMoneyReport([...months([null, null, 10, 12]), { month: '2027-01', days: 99 }], '2026-12');
    expect(report.points).toEqual([
      { month: '2026-03', days: 10 },
      { month: '2026-04', days: 12 },
    ]);
    expect(report.current).toBe(12);
  });

  test('offers YNAB’s windows only past six and twelve months of figures', () => {
    const thirteen = Array.from({ length: 13 }, (_, i) => {
      const month = new Date(Date.UTC(2025, 11 + i, 1)).toISOString().slice(0, 7);
      return { month, days: 5 + i };
    });
    expect(ageOfMoneyReport(months([5, 6, 7, 8, 9, 10]), '2026-12').windows).toEqual([]);
    expect(ageOfMoneyReport(months([5, 6, 7, 8, 9, 10, 11]), '2026-12').windows.map((w) => w.label)).toEqual([
      '6 Months',
      '1 Year',
    ]);
    expect(ageOfMoneyReport(thirteen, '2026-12').windows.map((w) => w.label)).toEqual([
      '6 Months',
      '1 Year',
      '2 Years',
    ]);
    expect(AGE_OF_MONEY_WINDOWS.map((w) => [w.id, w.months])).toEqual([
      ['6m', 6],
      ['1y', 12],
      ['2y', 24],
    ]);
  });

  test('a window slices the latest months and averages them for the overlay', () => {
    const points = months([4, 8, 12, 16, 20, 24, 28]).map((p) => ({ month: p.month, days: p.days as number }));
    expect(ageOfMoneySlice(points, 6).points.map((p) => p.month)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
    ]);
    expect(ageOfMoneySlice(points, 6).average).toBe(18);
    expect(ageOfMoneySlice(points, 24).points).toHaveLength(7);
    expect(ageOfMoneySlice(points, 24).average).toBe(16);
    expect(ageOfMoneySlice([], 6)).toEqual({ points: [], average: null });
  });

  test('the words match YNAB’s report, and days are singular only for one', () => {
    expect(AGE_OF_MONEY_REPORT_WORDS.current).toBe('Current');
    expect(AGE_OF_MONEY_REPORT_WORDS.understanding).toBe('Understanding Age of Money');
    expect(AGE_OF_MONEY_REPORT_WORDS.average).toBe('Average');
    expect(AGE_OF_MONEY_WORDS.days(1)).toBe('1 day');
    expect(AGE_OF_MONEY_WORDS.days(17)).toBe('17 days');
  });
});
