// The transactions behind a spending report's rows (reportItems): they come from the same pass as the report, so a
// row's items add up to the row, month by month, on both rules and under every filter. The Reports page's drill-down
// lists these, so a row and its list can never disagree.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import {
  buildReport,
  type ReportFilter,
  type ReportRow,
  reportChoices,
  reportItems,
} from '../../src/engine/budget/reports/reports';
import type { Rules } from '../../src/engine/core/math';
import { HIDDEN_MASTER, UNCATEGORIZED } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';

const tx = (e: Partial<Entity> & { entityId: string }): Entity =>
  ({ entityType: 'transaction', accountId: 'ACC', cleared: 'Uncleared', accepted: true, ...e }) as Entity;

const budget = (): Map<string, Entity> =>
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
        entityId: 'CARD',
        accountName: 'Card',
        accountType: 'CreditCard',
        onBudget: true,
        sortableIndex: 2,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Savings',
        accountType: 'Savings',
        onBudget: false,
        sortableIndex: 3,
      },
      {
        entityType: 'masterCategory',
        entityId: HIDDEN_MASTER,
        name: 'Hidden Categories',
        type: 'OUTFLOW',
        sortableIndex: -1073741824,
      },
      {
        entityType: 'masterCategory',
        entityId: 'EVERYDAY',
        name: 'Everyday',
        type: 'OUTFLOW',
        sortableIndex: 1879048191,
      },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Groceries',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'GAS',
        name: 'Fuel',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 2,
      },
      {
        entityType: 'category',
        entityId: 'OLD',
        name: 'Everyday ` Old ` EVERYDAY',
        type: 'OUTFLOW',
        masterCategoryId: HIDDEN_MASTER,
        sortableIndex: 1,
      },
      { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
      { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', enabled: true },
      { entityType: 'payee', entityId: 'Payee/Transfer:CARD', name: 'Transfer : Card', enabled: true },
      tx({ entityId: 'S1', date: '2026-09-05', amount: -20, payeeId: 'SHOP', categoryId: 'FOOD', memo: 'weekly' }),
      tx({ entityId: 'O1', date: '2026-10-02', amount: -40.5, payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx({ entityId: 'O2', date: '2026-10-03', amount: 5, payeeId: 'SHOP', categoryId: 'FOOD' }),
      tx({
        entityId: 'O3',
        date: '2026-10-09',
        amount: -100,
        payeeId: 'SHOP',
        categoryId: 'Category/__Split__',
        memo: 'big shop',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'O3_0', amount: -70, categoryId: 'FOOD' },
          { entityType: 'subTransaction', entityId: 'O3_1', amount: -30, categoryId: 'GAS', memo: 'can' },
        ],
      }),
      tx({
        entityId: 'O4',
        date: '2026-10-01',
        amount: 2000,
        payeeId: 'BOSS',
        categoryId: 'Category/__ImmediateIncome__',
      }),
      tx({ entityId: 'O5', date: '2026-10-04', amount: -10, categoryId: 'OLD' }),
      tx({ entityId: 'O6', date: '2026-10-05', amount: -7, payeeId: 'SHOP' }),
      tx({
        entityId: 'O7',
        date: '2026-10-10',
        amount: -50,
        payeeId: 'Payee/Transfer:SAV',
        categoryId: 'GAS',
        transferTransactionId: 'O7_T',
      }),
      tx({
        entityId: 'O7_T',
        accountId: 'SAV',
        date: '2026-10-10',
        amount: 50,
        payeeId: 'Payee/Transfer:ACC',
        transferTransactionId: 'O7',
      }),
      // A card payment between budget accounts is not spending.
      tx({
        entityId: 'P1',
        date: '2026-10-11',
        amount: -60,
        payeeId: 'Payee/Transfer:CARD',
        transferTransactionId: 'P1_T',
      }),
      tx({
        entityId: 'P1_T',
        accountId: 'CARD',
        date: '2026-10-11',
        amount: 60,
        payeeId: 'Payee/Transfer:ACC',
        transferTransactionId: 'P1',
      }),
      tx({ entityId: 'C1', accountId: 'CARD', date: '2026-10-12', amount: -12.34, payeeId: 'SHOP', categoryId: 'GAS' }),
      tx({ entityId: 'SAV0', accountId: 'SAV', date: '2026-09-01', amount: 1000 }),
      { entityType: 'monthlyBudget', entityId: 'MB/2026-09', month: '2026-09-01' },
      { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
    ].map((e) => [e.entityId, e as Entity]),
  );

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-09', to: '2026-10', accounts: null, categories: null, payees: null };
const cents = (n: number) => Math.round(n * 100);

/** The rows a spending report's TOTAL adds up: lines, and groups written as one row. */
const leaves = (rows: ReportRow[]): ReportRow[] =>
  rows.flatMap((r) => (r.kind === 'line' || (r.kind === 'group' && !r.children.length) ? [r] : leaves(r.children)));

const FILTERS: [string, ReportFilter][] = [
  ['everything', ALL],
  ['one month', { ...ALL, from: '2026-10' }],
  ['one category', { ...ALL, categories: ['FOOD'] }],
  ['uncategorized and hidden', { ...ALL, categories: [UNCATEGORIZED, 'OLD'] }],
  ['one account', { ...ALL, accounts: ['CARD'] }],
  ['one payee', { ...ALL, payees: ['SHOP'] }],
  ['no payee', { ...ALL, payees: [''] }],
];

describe.each<Rules | undefined>([undefined, 'nynab'])('report items, rules %s', (rules) => {
  it.each(FILTERS)('a row’s items add up to the row, month by month: %s', (_, f) => {
    for (const kind of ['spending-by-category', 'spending-by-payee'] as const) {
      const synced = budget();
      const report = buildReport(synced, emptyLog(), kind, f, TODAY, rules);
      const items = reportItems(synced, emptyLog(), kind, f, TODAY, rules);
      const rows = leaves(report.rows);
      for (const row of rows) {
        const mine = items.filter((i) => i.key === row.key || (row.kind === 'group' && i.group === row.key));
        report.months.forEach((m, k) => {
          const sum = mine.filter((i) => i.month === m).reduce((s, i) => s + cents(i.amount), 0);
          expect(sum, `${kind} ${row.label} ${m}`).toBe(cents(row.values[k]));
        });
      }
      // Every item is in some row: nothing listed that the report leaves out.
      for (const i of items)
        expect(
          rows.some((r) => i.key === r.key || (r.kind === 'group' && i.group === r.key)),
          `${kind} ${i.id}`,
        ).toBe(true);
      const total = report.rows.find((r) => r.kind === 'total');
      expect(
        items.reduce((s, i) => s + cents(i.amount), 0),
        kind,
      ).toBe(cents(total?.total ?? 0));
    }
  });
});

describe('report items', () => {
  it('lists a split by its lines, each with its own memo or the split’s, and signs money out as positive', () => {
    const items = reportItems(budget(), emptyLog(), 'spending-by-category', ALL, TODAY);
    expect(items.filter((i) => i.parentId === 'O3').map((i) => [i.id, i.key, i.amount, i.memo])).toEqual([
      ['O3_0', 'FOOD', 70, 'big shop'],
      ['O3_1', 'GAS', 30, 'can'],
    ]);
    expect(items.find((i) => i.id === 'O2')?.amount).toBe(-5);
    expect(items.find((i) => i.id === 'S1')).toMatchObject({
      date: '2026-09-05',
      month: '2026-09',
      payee: 'Shop',
      accountId: 'ACC',
      memo: 'weekly',
      group: 'EVERYDAY',
    });
    expect(items.some((i) => i.id === 'O4' || i.id === 'P1' || i.id === 'P1_T')).toBe(false);
  });

  it('the report’s rows carry the keys their items do', () => {
    const report = buildReport(budget(), emptyLog(), 'spending-by-category', ALL, TODAY);
    expect(report.rows.filter((r) => r.kind === 'group').map((r) => [r.label, r.key])).toEqual([
      ['Uncategorized Transactions', '__Uncategorized__'],
      ['Everyday', 'EVERYDAY'],
      ['Hidden Categories', HIDDEN_MASTER],
    ]);
    const payees = buildReport(budget(), emptyLog(), 'spending-by-payee', ALL, TODAY);
    expect(payees.rows.filter((r) => r.kind === 'line').map((r) => r.key)).toEqual(['', 'Shop', 'Transfer : Savings']);
  });

  it('choices name the first month with anything in it', () => {
    expect(reportChoices(budget(), emptyLog(), TODAY).firstData).toBe('2026-09');
    expect(reportChoices(new Map(), emptyLog(), TODAY).firstData).toBe(null);
  });
});
