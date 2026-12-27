// The Spending report's figures (src/engine/budget/reports/spending.ts): typical months, comparisons, a month still going,
// shares, money back, the ranking, outliers and a category running high.
import { describe, expect, test } from 'vitest';
import type { Report, ReportItem } from '../../src/engine/budget/reports';
import { currencyOf } from '../../src/engine/core/currency';
import {
  arrange,
  baseOf,
  budgetedFor,
  changeOf,
  lensRows,
  isOverBudget,
  movedBy,
  byDay,
  daysCounted,
  figures,
  type LensRow,
  type Period,
  payeesOf,
  rangeMonths,
  totalFigure,
  transactionsOf,
  typical,
} from '../../src/engine/budget/reports/spending';

const usd = currencyOf('en_US', 'USD', 'en_US');
// Dec 2025 … Nov 2026: 12 months, the range is Nov 2026.
const MONTHS = Array.from({ length: 12 }, (_, i) => (i === 0 ? '2025-12' : `2026-${String(i).padStart(2, '0')}`));
const P: Period = { months: MONTHS, from: '2026-11', to: '2026-11', today: '2026-12-10', firstData: '2025-12' };
const row = (key: string, values: number[], extra: Partial<LensRow> = {}): LensRow => ({
  key,
  label: key,
  isGroup: false,
  group: null,
  values,
  children: [],
  ...extra,
});
const none = new Map<string, number>();

describe('typical', () => {
  test('the median of the 6 months before the range, so one big month does not move it', () => {
    //          Dec Jan Feb Mar Apr May  Jun  Jul Aug Sep Oct Nov
    const v = [0, 0, 0, 0, 0, 100, 90, 110, 900, 95, 105, 300];
    expect(typical(v, P)).toEqual({ value: 102.5, yearly: false });
  });

  test('fewer than 3 months since the row began, or since the budget did: new', () => {
    expect(typical([0, 0, 0, 0, 0, 0, 0, 0, 0, 50, 60, 70], P)).toBeNull();
    expect(typical([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10], { ...P, firstData: '2026-09' })).toBeNull();
    expect(typical([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 70], P)).toBeNull();
  });

  test('half the window at nothing is a yearly row: the last 12 months over 12, never flagged', () => {
    const v = [1200, 0, 0, 40, 0, 0, 0, 0, 0, 0, 0, 1284];
    // The window (May–Oct) has 6 zeros… but the row's first spending is Dec, so all 6 count.
    expect(typical(v, P)).toEqual({ value: (1200 + 40) / 11, yearly: true });
    const f = figures([row('insurance', v)], P, 'typical', () => none, usd).rows[0];
    expect(f.basis).toBe('yearly');
    expect(f.flagged).toBe(false);
  });
});

describe('comparisons', () => {
  const v = [0, 0, 0, 0, 0, 100, 100, 100, 100, 100, 100, 200];
  test('against typical, the month before, the same month a year before', () => {
    expect(baseOf(v, P, 'typical', none, 2)).toEqual({ value: 100, basis: 'typical' });
    expect(baseOf(v, P, 'prev', none, 2)).toEqual({ value: 100, basis: 'prev' });
    // Nov 2025 is before the report's months: nothing to compare with.
    expect(baseOf(v, P, 'year', none, 2)).toBeNull();
    expect(baseOf(v, { ...P, from: '2026-10' }, 'prev', none, 2)).toEqual({ value: 200, basis: 'prev' });
  });

  test('a month still going is compared up to today’s day on both sides', () => {
    const now = { ...P, today: '2026-11-10' };
    const day = new Map([
      ['2026-05', 30],
      ['2026-06', 40],
      ['2026-07', 50],
      ['2026-08', 60],
      ['2026-09', 70],
      ['2026-10', 80],
    ]);
    // Median of May–Oct up to the 10th: 55, not the whole months' 100.
    expect(baseOf(v, now, 'typical', day, 2)).toEqual({ value: 55, basis: 'typical' });
    expect(baseOf(v, now, 'prev', day, 2)).toEqual({ value: 80, basis: 'prev' });
  });

  test('a range all in the future compares with nothing', () => {
    expect(baseOf(v, { ...P, today: '2026-10-01' }, 'typical', none, 2)).toBeNull();
  });

  test('byDay adds up each month’s items up to today’s day', () => {
    const item = (id: string, date: string, amount: number, key = 'A'): ReportItem => ({
      id,
      parentId: null,
      date,
      month: date.slice(0, 7),
      key,
      group: 'G',
      payee: null,
      accountId: 'X',
      memo: null,
      amount,
    });
    const items = [
      item('1', '2026-10-03', 10),
      item('2', '2026-10-10', 5),
      item('3', '2026-10-11', 99),
      item('4', '2026-10-01', 7, 'B'),
    ];
    const at = byDay(items, '2026-11-10', 2);
    expect(at(row('A', [])).get('2026-10')).toBe(15);
    expect(at(row('G', [], { isGroup: true })).get('2026-10')).toBe(22);
    expect(at(null).get('2026-10')).toBe(22);
  });
});

describe('figures and the ranking', () => {
  const rows = [
    row('rent', [...Array(11).fill(1450), 1450]),
    row('food', [0, 0, 0, 0, 0, 400, 420, 410, 380, 400, 390, 612.4]),
    row('coffee', [0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 4, 9]),
    row('refund', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -60]),
  ];
  const { rows: figs, total } = figures(rows, P, 'typical', () => none, usd);

  test('TOTAL nets the money back; shares are of it', () => {
    expect(total).toBe(2011.4);
    const by = Object.fromEntries(figs.map((f) => [f.row.key, f]));
    expect(by.rent.share).toBeCloseTo(1450 / 2011.4);
    expect(by.refund.share).toBeNull();
  });

  test('a rise is flagged only past a quarter of typical and 2% of the TOTAL', () => {
    const by = Object.fromEntries(figs.map((f) => [f.row.key, f]));
    expect([by.food.delta, by.food.flagged]).toEqual([212.4, true]);
    // 9 against 4 is more than a quarter, but under 2% of 2,011.40.
    expect([by.coffee.delta, by.coffee.flagged]).toEqual([5, false]);
    expect([by.rent.delta, by.rent.flagged]).toEqual([0, false]);
  });

  test('money back goes below the ranking; ranked rows plus more minus back is TOTAL', () => {
    const { shown, more, back } = arrange(figs, 'spent', false);
    expect(shown.map((f) => f.row.key)).toEqual(['rent', 'food', 'coffee']);
    expect(back.map((f) => f.row.key)).toEqual(['refund']);
    expect(more).toEqual([]);
    expect([...shown, ...more, ...back].reduce((s, f) => s + f.spent, 0)).toBeCloseTo(total);
    expect(arrange(figs, 'change', false).shown.map((f) => f.row.key)).toEqual(['food', 'coffee', 'rent']);
  });

  test('past 16 rows the rest are one more row, opened on asking', () => {
    const many = Array.from({ length: 20 }, (_, i) => row(`r${i}`, [...Array(11).fill(0), i + 1]));
    const f = figures(many, P, 'typical', () => none, usd).rows;
    expect(arrange(f, 'spent', false).shown).toHaveLength(15);
    expect(arrange(f, 'spent', false).more).toHaveLength(5);
    expect(arrange(f, 'spent', true).shown).toHaveLength(20);
  });

  test('the whole range against its own typical', () => {
    expect(totalFigure(rows, P, 'typical', none, 2)).toEqual({ total: 2011.4, base: 1854, delta: 157.4 });
  });
});

describe('a month’s last day', () => {
  test('counts the month whole, and every other month whole too', async () => {
    const { isLastDay } = await import('../../src/engine/budget/reports/spending');
    expect([
      isLastDay('2026-11-30'),
      isLastDay('2026-11-29'),
      isLastDay('2026-02-28'),
      isLastDay('2024-02-28'),
    ]).toEqual([true, false, true, false]);
    const item = (date: string, amount: number): ReportItem => ({
      id: date,
      parentId: null,
      date,
      month: date.slice(0, 7),
      key: 'A',
      group: null,
      payee: null,
      accountId: 'X',
      memo: null,
      amount,
    });
    expect(byDay([item('2026-10-31', 9)], '2026-11-30', 2)(null).get('2026-10')).toBe(9);
    expect(byDay([item('2026-10-31', 9)], '2026-11-29', 2)(null).get('2026-10')).toBeUndefined();
  });
});

describe('days and months', () => {
  test('a day is calendar days: Nov 2026 is 30, YNAB’s 4,380.80 ÷ 30 = 146.03', () => {
    expect(daysCounted(P)).toBe(30);
    expect(Math.round((4380.8 / daysCounted(P)) * 100) / 100).toBe(146.03);
  });
  test('this month counts up to today; future months and months before the budget not at all', () => {
    expect(daysCounted({ ...P, today: '2026-11-12' })).toBe(12);
    expect(rangeMonths({ ...P, from: '2025-11', to: '2027-01', today: '2026-11-12' }).counted).toHaveLength(12);
  });
});

describe('the drill-down', () => {
  const item = (id: string, month: string, amount: number, payee = 'Shop'): ReportItem => ({
    id,
    parentId: null,
    date: `${month}-05`,
    month,
    key: 'food',
    group: 'G',
    payee,
    accountId: 'X',
    memo: null,
    amount,
  });
  const items = [
    ...['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((m, i) => item(`b${i}`, m, 40)),
    item('n1', '2026-11', 45),
    item('n2', '2026-11', 300, 'Garage'),
    item('n3', '2026-11', -5),
  ];
  test('the largest first, an outlier marked, the list adding up to the row', () => {
    const { list, outliers } = transactionsOf(row('food', []), items, P);
    expect(list.map((i) => i.id)).toEqual(['n2', 'n1', 'n3']);
    expect([...outliers]).toEqual(['n2']);
    // The same 300 paid to the same payee before is not unusual.
    expect([...transactionsOf(row('food', []), [...items, item('b6', '2026-10', 290, 'Garage')], P).outliers]).toEqual(
      [],
    );
    expect(payeesOf(list, 2)).toEqual([
      { payee: 'Garage', amount: 300, count: 1 },
      { payee: 'Shop', amount: 40, count: 2 },
    ]);
  });
});

describe('against budget', () => {
  const months = [
    { month: '2026-10', categories: { food: [400, 0, 0] as const, fuel: [100, 0, 0] as const } },
    { month: '2026-11', categories: { food: [450, 0, 0] as const, fuel: [100, 0, 0] as const } },
  ];
  test('a category’s budget over the range, a group’s by all its categories the filter keeps, none by payee or for Uncategorized', () => {
    const members = { G: ['food', 'fuel', 'gym'] };
    const m = [...months, { month: '2026-11', categories: { gym: [30, 0, 0] as const } }];
    expect(
      budgetedFor(row('food', [], { group: 'G' }), months, { from: '2026-11', to: '2026-11' }, 2, members, null),
    ).toBe(450);
    expect(
      budgetedFor(row('food', [], { group: 'G' }), months, { from: '2026-10', to: '2026-11' }, 2, members, null),
    ).toBe(850);
    // The group counts gym, which nothing was spent in (it is not among the row's children), as YNAB's Assigned does.
    expect(
      budgetedFor(
        row('G', [], { isGroup: true, children: [row('food', [])] }),
        m,
        { from: '2026-11', to: '2026-11' },
        2,
        members,
        null,
      ),
    ).toBe(580);
    expect(
      budgetedFor(
        row('G', [], { isGroup: true, children: [row('food', [])] }),
        m,
        { from: '2026-11', to: '2026-11' },
        2,
        members,
        ['food'],
      ),
    ).toBe(450);
    expect(budgetedFor(row('Shop', []), months, { from: '2026-11', to: '2026-11' }, 2, members, null)).toBeNull();
    expect(
      budgetedFor(
        row('__Uncategorized__', [], { isGroup: true }),
        months,
        { from: '2026-11', to: '2026-11' },
        2,
        { __Uncategorized__: ['Category/__Uncategorized__'] },
        null,
      ),
    ).toBeNull();
  });
  test('over budget is flagged past a tenth of it and half a percent of everything', () => {
    expect([isOverBudget(50, 450, 4000), isOverBudget(40, 450, 4000), isOverBudget(-10, 450, 4000)]).toEqual([
      true,
      false,
      false,
    ]);
    const f = figures(
      [row('food', [...Array(11).fill(0), 612.4], { group: 'G' })],
      P,
      'budget',
      () => none,
      usd,
      () => 450,
    ).rows[0];
    expect([f.base, f.delta, f.basis, f.flagged]).toEqual([450, 162.4, 'budget', true]);
  });
});

describe('what moved it', () => {
  const it = (id: string, date: string, amount: number, payee: string): ReportItem => ({
    id,
    parentId: null,
    date,
    month: date.slice(0, 7),
    key: 'food',
    group: 'G',
    payee,
    accountId: 'X',
    memo: null,
    amount,
  });
  const items = [
    it('1', '2026-10-03', 100, 'Shop'),
    it('2', '2026-10-20', 50, 'Market'),
    it('3', '2026-11-04', 130, 'Shop'),
    it('4', '2026-11-08', 90, 'Garage'),
  ];
  test('each payee against the months before; together they make the row’s change', () => {
    const moved = movedBy(row('food', []), items, P, 'prev', 2);
    expect(moved).toEqual([
      { payee: 'Garage', now: 90, before: 0, delta: 90 },
      { payee: 'Market', now: 0, before: 50, delta: -50 },
      { payee: 'Shop', now: 130, before: 100, delta: 30 },
    ]);
    expect(moved?.reduce((s, m) => s + m.delta, 0)).toBe(220 - 150);
  });
  test('a month still going counts the month before up to the same day; typical and budget have no payee list', () => {
    expect(
      movedBy(row('food', []), items, { ...P, today: '2026-11-10' }, 'prev', 2)?.find((m) => m.payee === 'Market'),
    ).toBeUndefined();
    expect(movedBy(row('food', []), items, P, 'typical', 2)).toBeNull();
    expect(movedBy(row('food', []), items, P, 'budget', 2)).toBeNull();
  });
});

describe('the change column adds up', () => {
  // October: a car repair and a refund; November: nothing on the car, the refund gone, more food.
  const rows = [
    row('rent', [...Array(10).fill(1450), 1450, 1450]),
    row('car', [...Array(10).fill(0), 340, 0]),
    row('misc', [...Array(10).fill(0), -0.5, 279.99]),
    row('food', [...Array(10).fill(0), 100, 220.67]),
    row('refund', [...Array(10).fill(0), 0, -60]),
    row('insurance', [1200, ...Array(11).fill(0)]),
    row('never', Array(12).fill(0)),
  ];

  test('a row with nothing spent that had spending before is listed, so the rows’ changes make the TOTAL’s', () => {
    const { rows: figs } = figures(rows, P, 'prev', () => none, usd);
    expect(changeOf(figs, 2)).toBeCloseTo(totalFigure(rows, P, 'prev', none, 2).delta ?? Number.NaN);
    const { gone } = arrange(figs, 'spent', false);
    expect(gone.map((f) => [f.row.key, f.delta])).toEqual([['car', -340]]);
  });

  test('nothing on either side, or nothing against a budget, is not listed', () => {
    const keys = (vs: 'prev' | 'typical' | 'budget') =>
      figures(
        rows,
        P,
        vs,
        () => none,
        usd,
        () => 50,
      ).rows.map((f) => f.row.key);
    expect(keys('prev')).not.toContain('never');
    expect(keys('prev')).not.toContain('insurance');
    expect(keys('budget')).not.toContain('car');
  });

  test('a row with nothing spent is not ranked, has no share and is not money back', () => {
    const { rows: figs } = figures(rows, P, 'prev', () => none, usd);
    const { shown, back, gone } = arrange(figs, 'spent', true);
    expect(shown.map((f) => f.row.key)).not.toContain('car');
    expect(back.map((f) => f.row.key)).toEqual(['refund']);
    expect(gone[0].share).toBe(0);
  });

  test('a row compared with money back changes by more than it spent', () => {
    const misc = figures(rows, P, 'prev', () => none, usd).rows.find((f) => f.row.key === 'misc');
    expect([misc?.base, misc?.delta]).toEqual([-0.5, 280.49]);
  });
});

describe('the lens rows', () => {
  test('the uncategorized group is called Uncategorized, as its one row is', () => {
    const report = {
      months: MONTHS,
      rows: [
        {
          kind: 'group',
          key: '__Uncategorized__',
          label: 'Uncategorized Transactions',
          values: Array(12).fill(0),
          children: [],
        },
      ],
    } as unknown as Report;
    expect(lensRows(report, 'group')[0].label).toBe('Uncategorized');
  });
});

describe('the change column adds up in a month still going', () => {
  const item = (id: string, key: string, date: string, amount: number): ReportItem => ({
    id,
    parentId: null,
    date,
    month: date.slice(0, 7),
    key,
    group: 'G',
    payee: null,
    accountId: 'X',
    memo: null,
    amount,
  });
  // November up to the 12th against October up to the 12th.
  const now: Period = { ...P, today: '2026-11-12' };
  const items = [
    item('1', 'food', '2026-10-05', 80),
    item('2', 'food', '2026-11-03', 120),
    item('3', 'car', '2026-10-08', 340), // before the 12th, nothing in November: listed as nothing spent
    item('4', 'gift', '2026-10-25', 50), // after the 12th: not counted against November so far, not listed
    item('5', 'refund', '2026-10-02', -25),
    item('6', 'misc', '2026-11-09', 30),
  ];
  const valuesOf = (key: string) =>
    MONTHS.map((m) => items.filter((i) => i.key === key && i.month === m).reduce((s, i) => s + i.amount, 0));
  const rows = ['food', 'car', 'gift', 'refund', 'misc'].map((k) => row(k, valuesOf(k)));
  const upToDay = byDay(items, now.today, 2);

  test('every row’s change, the ones with nothing spent included, make the TOTAL’s', () => {
    const { rows: figs } = figures(rows, now, 'prev', upToDay, usd);
    const whole = totalFigure(rows, now, 'prev', upToDay(null), 2);
    expect(whole.delta).toBe(150 - 395);
    expect(changeOf(figs, 2)).toBeCloseTo(whole.delta ?? Number.NaN);
    expect(arrange(figs, 'spent', false).gone.map((f) => f.row.key)).toEqual(['car', 'refund']);
  });
});
