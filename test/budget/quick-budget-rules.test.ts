import { describe, expect, it, test } from 'vitest';
import {
  cellSuggestions,
  historyMonths,
  monthFill,
  type QuickCell,
  type QuickSource,
} from '../../src/engine/budget/plan/quick-budget';

type Cells = Record<string, Record<string, Partial<QuickCell>>>;

/** Months are those of `cells`, by month and then category. */
const source = (cells: Cells, scheduled: Record<string, number> = {}, digits = 2): QuickSource => ({
  hasData: (month) => month in cells,
  cell: (month, id) => {
    const cell = cells[month]?.[id];
    return cell && { budgeted: 0, spent: 0, balance: 0, ...cell };
  },
  scheduled: (month, id) => scheduled[`${month} ${id}`] ?? 0,
  digits,
});

const TODAY = '2026-06-17';
const spent = (byMonth: Record<string, number>): Cells =>
  Object.fromEntries(Object.entries(byMonth).map(([month, amount]) => [month, { food: { spent: amount } }]));
const offered = (s: QuickSource, kind: string, month = '2026-06') =>
  cellSuggestions(s, month, 'food', TODAY).find((x) => x.kind === kind);

describe('history', () => {
  it('reaches back to the furthest month with data, over gaps', () => {
    expect(historyMonths(source(spent({ '2026-01': 1, '2026-04': 1 })), '2026-06', TODAY)).toBe(5);
  });

  it('stops at 12 months, and is 0 with no data in them', () => {
    expect(historyMonths(source(spent({ '2025-06': 1 })), '2026-06', TODAY)).toBe(12);
    expect(historyMonths(source(spent({ '2024-01': 1, '2026-05': 1 })), '2026-06', TODAY)).toBe(1);
    expect(historyMonths(source(spent({ '2025-05': 1 })), '2026-06', TODAY)).toBe(0);
  });

  it('counts this month only when budgeting a later one', () => {
    const s = source(spent({ '2026-06': 1 }));
    expect(historyMonths(s, '2026-06', TODAY)).toBe(0);
    expect(historyMonths(s, '2026-05', TODAY)).toBe(0);
    expect(historyMonths(s, '2026-07', TODAY)).toBe(1);
    expect(historyMonths(s, '2026-12', TODAY)).toBe(1);
  });

  it('looks back from the present, whichever month is budgeted', () => {
    const s = source(spent({ '2026-04': 10, '2026-05': 20, '2026-06': 60 }));
    expect(offered(s, 'average', '2026-01')).toEqual({ kind: 'average', amount: 15, months: 2 });
    expect(offered(s, 'average', '2026-09')).toEqual({ kind: 'average', amount: 30, months: 3 });
  });
});

describe('averages', () => {
  it('divides by the months without data too', () => {
    expect(offered(source(spent({ '2026-03': 30 })), 'average')).toEqual({ kind: 'average', amount: 10, months: 3 });
  });

  test.each([
    ['a half up', 0.25, 0.13],
    ['a half towards positive when money came in', -0.25, -0.12],
    ['less than a half down', 0.24, 0.12],
    ['a small negative half to plain 0', -0.01, 0],
    ['a half that adding decimals leaves just short', 2.01, 1.01],
  ])('rounds %s', (_, total, average) => {
    expect(offered(source(spent({ '2026-04': total, '2026-05': 0 })), 'average')?.amount).toBe(average);
  });

  it("rounds to the currency's decimal places", () => {
    const cells = spent({ '2026-04': 5, '2026-05': 0 });
    expect(offered(source(cells, {}, 0), 'average')?.amount).toBe(3);
    expect(offered(source(spent({ '2026-04': 0.001, '2026-05': 0.002 }), {}, 3), 'average')?.amount).toBe(0.002);
  });

  it('is offered from 2 months, and the yearly one from 4', () => {
    const kinds = (first: string) =>
      cellSuggestions(source(spent({ [first]: 12 })), '2026-06', 'food', TODAY).map((x) => x.kind);
    const always = ['scheduled', 'balance-to-zero'];
    const last = ['budgeted-last-month', 'outflows-last-month'];
    expect(kinds('2026-05')).toEqual([...last, ...always]);
    expect(kinds('2026-04')).toEqual([...last, 'average', ...always]);
    expect(kinds('2026-02')).toEqual([...last, 'average-year', ...always]);
    expect(kinds('2026-03')).toEqual([...last, 'average', ...always]);
  });
});

describe('for one category', () => {
  it('offers everything in order, with months on the averages only', () => {
    const s = source(
      {
        '2026-02': { food: { spent: 80 } },
        '2026-03': { food: { spent: 30 } },
        '2026-05': { food: { budgeted: 100, spent: 90 } },
        '2026-06': { food: { budgeted: 50, balance: -20.5 } },
      },
      { '2026-06 food': 12.345 },
    );
    expect(cellSuggestions(s, '2026-06', 'food', TODAY)).toEqual([
      { kind: 'budgeted-last-month', amount: 100 },
      { kind: 'outflows-last-month', amount: 90 },
      { kind: 'average', amount: 40, months: 3 },
      { kind: 'average-year', amount: 50, months: 4 },
      { kind: 'scheduled', amount: 12.35 },
      { kind: 'balance-to-zero', amount: 70.5 },
    ]);
  });

  it('takes last month from the month budgeted, not from today', () => {
    const s = source({ '2025-12': { food: { budgeted: 7, spent: 8 } } });
    expect(offered(s, 'budgeted-last-month', '2026-01')?.amount).toBe(7);
    expect(offered(s, 'outflows-last-month', '2026-01')?.amount).toBe(8);
  });

  it('counts missing figures as 0', () => {
    expect(cellSuggestions(source({}), '2026-06', 'food', TODAY).map((x) => x.amount)).toEqual([0, 0, 0, 0]);
  });

  it('lowers the budgeted amount to use up a balance', () => {
    expect(offered(source({ '2026-06': { food: { budgeted: 50, balance: 80 } } }), 'balance-to-zero')?.amount).toBe(
      -30,
    );
  });
});

describe('for a whole month', () => {
  const s = source(
    {
      '2026-05': {
        food: { budgeted: 10, spent: 5 },
        rent: { budgeted: 20, spent: 6 },
        tiny: { budgeted: 0.001, spent: 0.001 },
        fun: { budgeted: 30, spent: 9 },
      },
      '2026-06': { rent: { budgeted: 1 }, fun: { balance: -4 } },
    },
    { '2026-06 food': 3, '2026-06 rent': 4 },
  );
  const ids = ['fun', 'rent', 'tiny', 'none', 'food'];

  it('sets to 0 only what has an amount', () => {
    expect(monthFill(s, 'zero', '2026-06', ids, TODAY)).toEqual([['rent', 0]]);
  });

  test.each([
    [
      'budgeted-last-month',
      [
        ['fun', 30],
        ['food', 10],
      ],
    ],
    [
      'outflows-last-month',
      [
        ['fun', 9],
        ['food', 5],
      ],
    ],
    // One month of history is enough here, though not to be offered on one category.
    [
      'average',
      [
        ['fun', 9],
        ['food', 5],
      ],
    ],
    [
      'average-year',
      [
        ['fun', 9],
        ['food', 5],
      ],
    ],
    ['scheduled', [['food', 3]]],
    ['balance-to-zero', [['fun', 4]]],
  ] as const)('%s fills the empty ones, in the order given, leaving out zeros', (kind, filled) => {
    expect(monthFill(s, kind, '2026-06', ids, TODAY)).toEqual(filled);
  });

  it('fills nothing from averages with no history', () => {
    expect(monthFill(source({}), 'average', '2026-06', ids, TODAY)).toEqual([]);
  });
});
