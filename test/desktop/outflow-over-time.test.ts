// Outflow Over Time's arithmetic (engine/budget/reports/outflow-over-time.ts) on made-up items: daily lines, cumulative
// lines that stop at today, and the average of the whole months before this month. Also the report's address tab.
import { describe, expect, test } from 'vitest';
import { outflowOverTime, type OutflowItem } from '../../src/engine/budget/reports/outflow-over-time';
import { hrefOf, parseRoute } from '../../src/desktop/model/routes';

const item = (date: string, amount: number): OutflowItem => ({ date, month: date.slice(0, 7), amount });
const ITEMS: OutflowItem[] = [
  item('2026-08-03', 10),
  item('2026-08-03', 5),
  item('2026-08-10', -2),
  item('2026-09-01', 20),
  item('2026-09-15', 7.5),
  item('2026-10-02', 0.1),
  item('2026-10-02', 0.2),
  item('2026-10-20', 5),
  item('2026-11-05', 40),
];

describe('outflow over time', () => {
  test('daily lines group each month by day, net of refunds, and leave out empty months', () => {
    const data = outflowOverTime(ITEMS, {
      from: '2026-07',
      to: '2026-11',
      today: '2026-12-19',
      firstData: '2026-08',
      cumulative: false,
      averageMonths: 0,
    });
    expect(data.monthCount).toBe(5);
    expect(data.lines.map((line) => line.month)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);
    expect(data.lines[0]).toEqual({
      month: '2026-08',
      total: 13,
      slot: 1,
      days: [
        { day: 3, value: 15 },
        { day: 10, value: -2 },
      ],
    });
    expect(data.lines[2].days).toEqual([
      { day: 2, value: 0.3 },
      { day: 20, value: 5 },
    ]);
    expect(data.total).toBe(85.8);
    // July is before the budget's first data, so the monthly average divides by August–November.
    expect(data.averageMonth).toBe(21.45);
    expect(data.average).toBeNull();
  });

  test('cumulative lines carry through every elapsed day: whole past months, this month to today', () => {
    const data = outflowOverTime(ITEMS, {
      from: '2026-09',
      to: '2026-11',
      today: '2026-11-10',
      firstData: '2026-08',
      cumulative: true,
      averageMonths: 0,
    });
    const [sep, oct, nov] = data.lines;
    expect(sep.days).toHaveLength(30);
    expect(sep.days[0]).toEqual({ day: 1, value: 20 });
    expect(sep.days[1]).toEqual({ day: 2, value: 20 });
    expect(sep.days[14]).toEqual({ day: 15, value: 27.5 });
    expect(sep.days[29]).toEqual({ day: 30, value: 27.5 });
    expect(oct.days).toHaveLength(31);
    expect(oct.days[30]).toEqual({ day: 31, value: 5.3 });
    expect(nov.days).toHaveLength(10);
    expect(nov.days[4]).toEqual({ day: 5, value: 40 });
    expect(nov.days[9]).toEqual({ day: 10, value: 40 });
  });

  test('the average is the last N whole months before this month, clipped to the first month with data', () => {
    const base = { today: '2026-12-19', from: '2026-09', to: '2026-11', cumulative: false, averageMonths: 3 };
    const clipped = outflowOverTime(ITEMS, { ...base, firstData: '2026-10' });
    expect(clipped.average?.months).toEqual(['2026-10', '2026-11']);
    expect(clipped.average?.days[1]).toEqual({ day: 2, value: 0.15 });
    expect(clipped.average?.days[4]).toEqual({ day: 5, value: 20 });
    expect(clipped.average?.days[30]).toEqual({ day: 31, value: 0 });
    expect(outflowOverTime(ITEMS, { ...base, firstData: '2026-08' }).average?.months).toEqual([
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
    expect(outflowOverTime(ITEMS, { ...base, firstData: '2026-12' }).average).toBeNull();
    expect(outflowOverTime(ITEMS, { ...base, firstData: '2026-08', averageMonths: 0 }).average).toBeNull();
  });

  test('a cumulative average carries each month’s end total across the rest of the month', () => {
    const data = outflowOverTime(ITEMS, {
      today: '2026-12-19',
      from: '2026-10',
      to: '2026-10',
      firstData: '2026-10',
      cumulative: true,
      averageMonths: 2,
    });
    expect(data.average?.months).toEqual(['2026-10', '2026-11']);
    expect(data.average?.days[0]).toEqual({ day: 1, value: 0 });
    expect(data.average?.days[1]).toEqual({ day: 2, value: 0.15 });
    expect(data.average?.days[30]).toEqual({ day: 31, value: 22.65 });
  });

  test('the report has its own address tab', () => {
    expect(parseRoute('/reports/outflow-over-time')).toEqual({ page: 'reports', tab: 'outflow-over-time' });
    expect(hrefOf({ page: 'reports', tab: 'outflow-over-time' })).toBe('/reports/outflow-over-time');
  });

  test('the monthly average divides only by months that have begun, from the first data', () => {
    const base = { firstData: '2026-08', cumulative: false, averageMonths: 0 };
    // A range to next March, seen on 10 November: August–November have begun, December–March haven't.
    const ahead = outflowOverTime(ITEMS, { ...base, from: '2026-08', to: '2027-03', today: '2026-11-10' });
    expect(ahead.monthCount).toBe(8);
    expect(ahead.total).toBe(85.8);
    expect(ahead.averageMonth).toBe(21.45);
    // A range wholly ahead has no month to divide by.
    expect(outflowOverTime(ITEMS, { ...base, from: '2027-01', to: '2027-03', today: '2026-11-10' }).averageMonth).toBe(
      0,
    );
  });

  test('the daily average skips days a month does not have', () => {
    const items = [item('2026-01-30', 30), item('2026-01-31', 31), item('2026-03-30', 10), item('2026-03-31', 11)];
    const data = outflowOverTime(items, {
      from: '2026-03',
      to: '2026-03',
      today: '2026-04-15',
      firstData: '2026-01',
      cumulative: false,
      averageMonths: 3,
    });
    expect(data.average?.months).toEqual(['2026-01', '2026-02', '2026-03']);
    // The 28th is in all three months; the 30th and 31st aren't in February, so it neither counts nor adds a zero.
    expect(data.average?.days[27]).toEqual({ day: 28, value: 0 });
    expect(data.average?.days[29]).toEqual({ day: 30, value: 20 });
    expect(data.average?.days[30]).toEqual({ day: 31, value: 21 });
  });

  test('the same month of two years gets two colours', () => {
    const items = [item('2025-11-02', 1), item('2026-01-02', 1), item('2026-11-02', 1)];
    const data = outflowOverTime(items, {
      from: '2025-11',
      to: '2026-11',
      today: '2026-12-01',
      firstData: '2025-11',
      cumulative: false,
      averageMonths: 0,
    });
    expect(data.lines.map((l) => [l.month, l.slot])).toEqual([
      ['2025-11', 1],
      ['2026-01', 2],
      ['2026-11', 3],
    ]);
  });
});
