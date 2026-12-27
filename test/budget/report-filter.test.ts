// Leaving a big one-off out of the reports: a row excluded is out of every figure, the rest stays as it was, what the
// total leaves out is named with its amount, and a category added later still counts (made-up figures).
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import {
  excludedFrom,
  excludeRow,
  includeAll,
  includeRow,
  isRowExcluded,
  listLabel,
  payeeItems,
  toggleAll,
  toggleShown,
} from '../../src/engine/budget/reports/report-filter';
import {
  buildReport,
  type ReportFilter,
  type ReportKind,
  reportChoices,
  reportItems,
} from '../../src/engine/budget/reports/reports';
import type { Entity } from '../../src/engine/sync';

const tx = (entityId: string, amount: number, e: Partial<Entity>): Entity =>
  ({
    entityType: 'transaction',
    entityId,
    accountId: 'ACC',
    date: '2026-10-05',
    amount,
    cleared: 'Uncleared',
    accepted: true,
    ...e,
  }) as Entity;
const category = (entityId: string, name: string, masterCategoryId: string, sortableIndex: number) => ({
  entityType: 'category',
  entityId,
  name,
  type: 'OUTFLOW',
  masterCategoryId,
  sortableIndex,
});
const budget = (more: object[] = []): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Savings',
        accountType: 'Savings',
        onBudget: false,
        sortableIndex: 2,
      },
      { entityType: 'masterCategory', entityId: 'BIG', name: 'Big things', type: 'OUTFLOW', sortableIndex: 1 },
      { entityType: 'masterCategory', entityId: 'DAILY', name: 'Daily', type: 'OUTFLOW', sortableIndex: 2 },
      category('ROOF', 'New roof', 'BIG', 1),
      category('CAR', 'Car', 'BIG', 2),
      category('FOOD', 'Groceries', 'DAILY', 1),
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'ROOFER', name: 'Roofer', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      tx('R', -9000, { payeeId: 'ROOFER', categoryId: 'ROOF' }),
      tx('C', -500, { payeeId: 'SHOP', categoryId: 'CAR' }),
      tx('F', -90, { payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx('N', -10, { categoryId: 'FOOD' }),
      tx('GONE', -7, { payeeId: 'DELETED', categoryId: 'FOOD' }),
      tx('T', -40, { payeeId: 'Payee/Transfer:SAV', categoryId: 'FOOD' }),
      tx('S', -100, {
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'S_0', amount: -60, categoryId: 'ROOF' },
          { entityType: 'subTransaction', entityId: 'S_1', amount: -40, categoryId: 'FOOD' },
        ],
      }),
      tx('I', 3000, { payeeId: 'BOSS', categoryId: 'Category/__ImmediateIncome__' }),
      ...more,
    ].map((e) => [(e as Entity).entityId, e as Entity]),
  );

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-10', to: '2026-10', accounts: null, categories: null, payees: null };
const choices = reportChoices(budget(), emptyLog(), TODAY);
const read = (kind: ReportKind, f: ReportFilter, m = budget()) => buildReport(m, emptyLog(), kind, f, TODAY);
const total = (kind: ReportKind, f: ReportFilter, label = 'TOTAL', m = budget()) =>
  read(kind, f, m).rows.find((r) => r.kind === 'total' && r.label === label)?.total;
const roof = excludeRow(ALL, { key: 'ROOF', isGroup: false }, 'category', choices);
const words = { all: 'All categories', one: 'category', many: 'categories' };
const categories = choices.groups.flatMap((g) => g.categories);

describe('excluding a row', () => {
  it('takes a category out of every report, its split lines too, and leaves income alone', () => {
    expect(total('spending-by-category', ALL)).toBe(9747);
    for (const kind of ['spending-by-category', 'spending-by-payee', 'spending-trends'] as const)
      expect(total(kind, roof)).toBe(687);
    expect(total('income-expense', roof, 'Total Income')).toBe(3000);
    expect(total('income-expense', roof, 'Net Income')).toBe(3000 - 687);
    for (const kind of ['spending-by-category', 'spending-by-payee'] as const)
      expect(reportItems(budget(), emptyLog(), kind, roof, TODAY).reduce((s, i) => s + i.amount, 0)).toBe(687);
  });

  it('still counts a category added later', () => {
    const later = budget([category('NEW', 'Later', 'DAILY', 3), tx('L', -5, { payeeId: 'SHOP', categoryId: 'NEW' })]);
    expect(total('spending-by-category', roof, 'TOTAL', later)).toBe(692);
  });

  it('takes out a whole group, and names it as one', () => {
    const f = excludeRow(ALL, { key: 'BIG', isGroup: true }, 'group', choices);
    expect(total('spending-by-category', f)).toBe(187);
    expect(listLabel(f, 'categories', choices, categories, words)).toBe('All but Big things');
  });

  it('takes out exactly a payee row: a named one, a transfer, and [No Payee] with the payees that are gone', () => {
    for (const row of read('spending-by-payee', ALL).rows.filter((r) => r.kind === 'line')) {
      const f = excludeRow(ALL, { key: row.key as string, isGroup: false }, 'payee', choices);
      expect(total('spending-by-payee', f)).toBe(9747 - row.total);
      expect(read('spending-by-payee', f).rows.some((r) => r.key === row.key)).toBe(false);
    }
    const transfer = excludeRow(ALL, { key: 'Transfer : Savings', isGroup: false }, 'payee', choices);
    expect(payeeItems(choices, transfer).at(-1)?.name).toBe('Transfer : Savings');
  });
});

describe('including one row again', () => {
  const food = { key: 'FOOD', isGroup: false };
  it('brings back that row alone', () => {
    const two = excludeRow(roof, food, 'category', choices);
    expect(includeRow(two, food, 'category', choices)).toEqual(roof);
    const big = { key: 'BIG', isGroup: true };
    expect(includeRow(excludeRow(roof, big, 'group', choices), big, 'group', choices)).toEqual({
      ...ALL,
      without: undefined,
    });
    for (const key of ['Shop', 'Transfer : Savings', '']) {
      const row = { key, isGroup: false };
      expect(includeRow(excludeRow(roof, row, 'payee', choices), row, 'payee', choices)).toEqual(roof);
    }
  });
  it('knows an excluded row from one that is only partly left out, or empty because of another', () => {
    const big = { key: 'BIG', isGroup: true };
    expect(isRowExcluded(roof, { key: 'ROOF', isGroup: false }, 'category', choices)).toBe(true);
    expect(isRowExcluded(roof, food, 'category', choices)).toBe(false);
    expect(isRowExcluded(roof, big, 'group', choices)).toBe(false);
    expect(isRowExcluded(excludeRow(ALL, big, 'group', choices), big, 'group', choices)).toBe(true);
    // Every purchase in Car was the shop's: the row is empty, but it is the payee that is excluded.
    expect(
      isRowExcluded(
        excludeRow(ALL, { key: 'Shop', isGroup: false }, 'payee', choices),
        { key: 'CAR', isGroup: false },
        'category',
        choices,
      ),
    ).toBe(false);
  });
});

describe('what the total leaves out', () => {
  const said = (f: ReportFilter, within: string | null = null) =>
    excludedFrom(
      f,
      choices,
      read('spending-by-category', f),
      (x) => read('spending-by-category', x),
      (n) => Math.round(n * 100) / 100,
      within,
    );
  it('is named with its amount, and includes again', () => {
    expect(said(ALL)).toBeNull();
    expect(said(roof)).toEqual({ names: 'New roof', count: 1, amount: 9060 });
    const two = excludeRow(roof, { key: 'FOOD', isGroup: false }, 'category', choices);
    expect(said(two)).toEqual({ names: 'New roof and Groceries', count: 2, amount: 9247 });
    expect(said(excludeRow(two, { key: 'Shop', isGroup: false }, 'payee', choices))).toEqual({
      names: 'New roof and 2 more',
      count: 3,
      amount: 9747,
    });
    expect(includeAll(two)).toEqual({ ...ALL, without: undefined });
  });
  it('inside a group is only what that group leaves out', () => {
    expect(said(roof, 'BIG')).toEqual({ names: 'New roof', count: 1, amount: 9060 });
    expect(said(roof, 'DAILY')).toBeNull();
  });
});

describe('a list filter', () => {
  const every = categories.map((c) => c.id);
  const label = (f: ReportFilter) => listLabel(f, 'categories', choices, categories, words);
  it('says everything, everything but some, or the few chosen', () => {
    expect(label(ALL)).toBe('All categories');
    expect(label(roof)).toBe('All but New roof');
    expect(label(toggleShown(roof, 'categories', 'FOOD', every))).toBe('All but 2 categories');
    expect(label({ ...ALL, categories: ['FOOD'] })).toBe('Groceries');
    expect(label({ ...ALL, categories: ['FOOD', 'CAR'] })).toBe('2 categories');
    expect(label({ ...ALL, categories: [] })).toBe('0 categories');
  });
  it('unchecks one from everything and checks it back, from none one at a time to everything', () => {
    const one = toggleShown(ALL, 'categories', 'FOOD', every);
    expect(one).toMatchObject({ categories: null, without: { categories: ['FOOD'] } });
    expect(toggleShown(one, 'categories', 'FOOD', every)).toEqual({ ...ALL, without: undefined });
    let f = toggleAll(ALL, 'categories', true);
    expect(f.categories).toEqual([]);
    for (const id of every) f = toggleShown(f, 'categories', id, every);
    expect(f.categories).toBeNull();
    // A row excluded from a chosen few comes back with one tap.
    const few = excludeRow(
      { ...ALL, categories: ['FOOD', 'CAR'] },
      { key: 'CAR', isGroup: false },
      'category',
      choices,
    );
    expect(label(few)).toBe('Groceries');
    expect(label(toggleShown(few, 'categories', 'CAR', every))).toBe('2 categories');
  });
});
