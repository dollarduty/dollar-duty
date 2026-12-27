// The transactions listed behind a Spending slice: the same engine items that make the slice's figure, so for the
// category, group and payee lenses their amounts add up to the row exactly (split lines, refunds and negative nets
// included), newest first, and a click on the selected row toggles it off.
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, type ReportFilter, reportItems } from '../../src/engine/budget/reports/reports';
import { figures, lensRows, type Period, sliceLines } from '../../src/engine/budget/reports/spending';
import { currencyOf, roundAmount } from '../../src/engine/core/currency';
import { HIDDEN_MASTER, IMMEDIATE_INCOME, SPLIT } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';
import { toggleReportSelection } from '../../src/desktop/model/reports';

const usd = currencyOf('en_US', 'USD', 'en_US');
const milli = (n: number) => Math.round(n * 1000);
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
        entityId: 'REFUND',
        name: 'Refunds',
        type: 'OUTFLOW',
        masterCategoryId: 'EVERYDAY',
        sortableIndex: 3,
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
      // Before the range: not in the slice, and not listed.
      tx({ entityId: 'S1', date: '2026-09-05', amount: -20, payeeId: 'SHOP', categoryId: 'FOOD', memo: 'weekly' }),
      tx({ entityId: 'O1', date: '2026-10-02', amount: -40.5, payeeId: 'SHOP', categoryId: 'FOOD', memo: 'market' }),
      // A refund nets Groceries down.
      tx({ entityId: 'O2', date: '2026-10-03', amount: 5, payeeId: 'SHOP', categoryId: 'FOOD' }),
      // A split transaction: each line is its own transaction line, under the same payee too.
      tx({
        entityId: 'O3',
        date: '2026-10-09',
        amount: -100,
        payeeId: 'SHOP',
        categoryId: SPLIT,
        memo: 'big shop',
        subTransactions: [
          { entityType: 'subTransaction', entityId: 'O3_0', amount: -70, categoryId: 'FOOD' },
          { entityType: 'subTransaction', entityId: 'O3_1', amount: -30, categoryId: 'GAS', memo: 'can' },
        ],
      }),
      // Income, an on-budget transfer and an off-budget account are left out as the report leaves them out.
      tx({ entityId: 'O4', date: '2026-10-01', amount: 2000, payeeId: 'BOSS', categoryId: IMMEDIATE_INCOME }),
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
      // A hidden category, no category and a category that nets negative.
      tx({ entityId: 'O5', date: '2026-10-04', amount: -10, categoryId: 'OLD' }),
      tx({ entityId: 'O6', date: '2026-10-05', amount: -7, payeeId: 'SHOP' }),
      tx({ entityId: 'R1', date: '2026-10-15', amount: 8, payeeId: 'SHOP', categoryId: 'REFUND' }),
      tx({ entityId: 'C1', accountId: 'CARD', date: '2026-10-12', amount: -12.34, payeeId: 'SHOP', categoryId: 'GAS' }),
      tx({ entityId: 'O8', date: '2026-10-18', amount: -19.99, payeeId: 'SHOP', categoryId: 'FOOD' }),
      { entityType: 'monthlyBudget', entityId: 'MB/2026-09', month: '2026-09-01' },
      { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
    ].map((e) => [e.entityId, e as Entity]),
  );

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-09', to: '2026-10', accounts: null, categories: null, payees: null };
const PERIOD: Period = {
  months: ['2026-09', '2026-10'],
  from: '2026-10',
  to: '2026-10',
  today: TODAY,
  firstData: '2026-09',
};
const names = {
  account: (id: string) => ({ ACC: 'Bank', CARD: 'Card', SAV: 'Savings' })[id] ?? id,
  category: (id: string | null) =>
    id === null ? 'Uncategorized' : ({ FOOD: 'Groceries', GAS: 'Fuel', REFUND: 'Refunds', OLD: 'Old' }[id] ?? id),
};

describe('slice transactions', () => {
  test.each(['category', 'group', 'payee'] as const)(
    'the %s lens lists lines that add up to every slice figure',
    (lens) => {
      const kind = lens === 'payee' ? 'spending-by-payee' : 'spending-by-category';
      const items = reportItems(budget(), emptyLog(), kind, ALL, TODAY);
      const report = buildReport(budget(), emptyLog(), kind, ALL, TODAY);
      const rows = lensRows(report, lens);
      const figs = figures(rows, PERIOD, 'typical', () => new Map(), usd);
      expect(figs.rows.length).toBeGreaterThan(0);
      for (const f of figs.rows) {
        const lines = sliceLines(f.row.key, lens, items, PERIOD, names);
        const sum = roundAmount(
          lines.reduce((s, l) => s + l.amount, 0),
          usd.digits,
        );
        expect(milli(sum), `${lens}: ${f.row.label}`).toBe(milli(f.spent));
        for (let i = 1; i < lines.length; i++) expect(lines[i - 1].date >= lines[i].date).toBe(true);
      }
      // The negative-net slice is listed with its refund, and the range's earlier month is not.
      if (lens === 'category') {
        const refund = figs.rows.find((f) => f.row.key === 'REFUND');
        expect(refund?.spent).toBe(-8);
        expect(sliceLines('REFUND', lens, items, PERIOD, names).map((l) => l.amount)).toEqual([-8]);
      }
    },
  );

  test('a payee’s split lines are lines of their own, with date, account, category, memo and signed amount', () => {
    const items = reportItems(budget(), emptyLog(), 'spending-by-payee', ALL, TODAY);
    const lines = sliceLines('Shop', 'payee', items, PERIOD, names);
    expect(lines.map((l) => l.date)).toEqual([
      '2026-10-18',
      '2026-10-15',
      '2026-10-12',
      '2026-10-09',
      '2026-10-09',
      '2026-10-05',
      '2026-10-03',
      '2026-10-02',
    ]);
    expect(
      lines.filter((l) => l.parentId === 'O3').map((l) => [l.id, l.parentId, l.category, l.memo, l.amount]),
    ).toEqual([
      ['O3_0', 'O3', 'Groceries', 'big shop', 70],
      ['O3_1', 'O3', 'Fuel', 'can', 30],
    ]);
    expect(lines.find((l) => l.id === 'O1')).toMatchObject({
      date: '2026-10-02',
      payee: 'Shop',
      account: 'Bank',
      category: 'Groceries',
      memo: 'market',
      amount: 40.5,
    });
    expect(lines.find((l) => l.id === 'O6')).toMatchObject({ categoryId: null, category: 'Uncategorized', amount: 7 });
    expect(lines.find((l) => l.id === 'R1')).toMatchObject({ category: 'Refunds', amount: -8 });
    expect(lines.some((l) => l.id === 'S1' || l.id === 'O4' || l.id === 'P1' || l.id === 'O7_T')).toBe(false);
  });

  test('clicking the selected row toggles it off; another selects; null clears', () => {
    expect(toggleReportSelection(undefined, 'FOOD')).toBe('FOOD');
    expect(toggleReportSelection('FOOD', 'FOOD')).toBeUndefined();
    expect(toggleReportSelection('FOOD', 'GAS')).toBe('GAS');
    expect(toggleReportSelection('FOOD', null)).toBeUndefined();
  });
});
