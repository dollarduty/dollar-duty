// The reports' totals agree with each other over random budgets: every spending report and Outflow Over Time come to the
// same spending, Income v. Expense and Income Breakdown to the same net, and that net is what the on-budget accounts'
// balances moved by. A new report that counts something the others don't fails here. Made-up figures only.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { incomeBreakdown } from '../../src/engine/budget/charts/income-breakdown';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { outflowOverTime } from '../../src/engine/budget/reports/outflow-over-time';
import {
  buildReport,
  type ItemisedReport,
  type Report,
  type ReportFilter,
  reportItems,
  type ReportKind,
} from '../../src/engine/budget/reports/reports';
import type { Entity } from '../../src/engine/sync';
import { runs } from '../support/runs';

const TODAY = '2026-11-15';
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const INCOME = ['Category/__ImmediateIncome__', 'Category/__DeferredIncome__'];
const SPENDING = ['RENT', 'FUEL', 'FUN', 'OLD', null];

const BASE = [
  { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  {
    entityType: 'account',
    entityId: 'SAV',
    accountName: 'Savings',
    accountType: 'Savings',
    onBudget: true,
    hidden: true,
    sortableIndex: 1,
  },
  {
    entityType: 'account',
    entityId: 'HOUSE',
    accountName: 'House',
    accountType: 'OtherAsset',
    onBudget: false,
    sortableIndex: 2,
  },
  { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 0 },
  { entityType: 'masterCategory', entityId: 'WANTS', name: 'Wants', type: 'OUTFLOW', sortableIndex: 1 },
  {
    entityType: 'masterCategory',
    entityId: 'MasterCategory/__Hidden__',
    name: 'Hidden',
    type: 'OUTFLOW',
    sortableIndex: 2,
  },
  {
    entityType: 'category',
    entityId: 'RENT',
    name: 'Rent',
    type: 'OUTFLOW',
    masterCategoryId: 'BILLS',
    sortableIndex: 0,
  },
  {
    entityType: 'category',
    entityId: 'FUEL',
    name: 'Fuel',
    type: 'OUTFLOW',
    masterCategoryId: 'BILLS',
    sortableIndex: 1,
  },
  {
    entityType: 'category',
    entityId: 'FUN',
    name: 'Fun',
    type: 'OUTFLOW',
    masterCategoryId: 'WANTS',
    sortableIndex: 0,
  },
  {
    entityType: 'category',
    entityId: 'OLD',
    name: 'BILLS ` Old ` 1',
    type: 'OUTFLOW',
    masterCategoryId: 'MasterCategory/__Hidden__',
    sortableIndex: 0,
  },
  { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
  { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
] as unknown as Entity[];

const cents = fc.integer({ min: -200_000, max: 200_000 });
const base = {
  date: fc
    .tuple(fc.constantFrom(...MONTHS), fc.integer({ min: 1, max: 28 }))
    .map(([m, d]) => `${m}-${String(d).padStart(2, '0')}`),
  cents,
  payeeId: fc.constantFrom('BOSS', 'SHOP', null),
};
const category = fc.constantFrom(...SPENDING, ...INCOME);
const txArb = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      ...base,
      t: fc.constant('plain' as const),
      accountId: fc.constantFrom('CHK', 'SAV', 'HOUSE'),
      categoryId: category,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      ...base,
      t: fc.constant('split' as const),
      lines: fc.array(fc.record({ cents, categoryId: category }), { minLength: 1, maxLength: 3 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      ...base,
      t: fc.constant('transfer' as const),
      to: fc.constantFrom('SAV', 'HOUSE'),
      categoryId: fc.constantFrom(...SPENDING),
    }),
  },
);
type Tx = typeof txArb extends fc.Arbitrary<infer T> ? T : never;

function budgetOf(txs: Tx[]): Map<string, Entity> {
  const made = txs.flatMap((x, i): object[] => {
    const id = `T${i}`;
    const tx = {
      entityType: 'transaction',
      entityId: id,
      accountId: 'CHK',
      date: x.date,
      amount: x.cents / 100,
      payeeId: x.payeeId,
      cleared: 'Cleared',
      accepted: true,
    };
    if (x.t === 'plain')
      return [{ ...tx, accountId: x.accountId, categoryId: x.accountId === 'HOUSE' ? null : x.categoryId }];
    if (x.t === 'split') {
      const subTransactions = x.lines.map((l, k) => ({
        entityType: 'subTransaction',
        entityId: `${id}S${k}`,
        parentTransactionId: id,
        amount: l.cents / 100,
        categoryId: l.categoryId,
      }));
      return [
        {
          ...tx,
          amount: x.lines.reduce((s, l) => s + l.cents, 0) / 100,
          categoryId: 'Category/__Split__',
          subTransactions,
        },
      ];
    }
    // Between on-budget accounts a transfer has no category; to a tracking account it is spending.
    return [
      {
        ...tx,
        payeeId: `Payee/Transfer:${x.to}`,
        targetAccountId: x.to,
        transferTransactionId: `${id}_T_0`,
        categoryId: x.to === 'HOUSE' ? x.categoryId : null,
      },
      {
        ...tx,
        entityId: `${id}_T_0`,
        accountId: x.to,
        amount: -x.cents / 100,
        payeeId: 'Payee/Transfer:CHK',
        targetAccountId: 'CHK',
        transferTransactionId: id,
        categoryId: null,
      },
    ];
  }) as Entity[];
  return new Map([...BASE, ...made].map((e) => [e.entityId, e]));
}

const toCents = (n: number) => Math.round(n * 100) + 0;
const last = (r: Report) => {
  const total = r.rows[r.rows.length - 1];
  return { months: total.values.map(toCents), total: toCents(total.total) };
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const minus = (n: number) => 0 - n;

describe('the reports agree with each other', () => {
  it.each(['ynab4', 'nynab'] as const)(
    'on one spending and one net, to the cent (%s)',
    (rules) => {
      fc.assert(
        fc.property(fc.array(txArb, { minLength: 1, maxLength: 25 }), fc.nat(4), fc.nat(4), (txs, a, b) => {
          const budget = budgetOf(txs);
          const f: ReportFilter = {
            from: MONTHS[Math.min(a, b)],
            to: MONTHS[Math.max(a, b)],
            accounts: null,
            categories: null,
            payees: null,
          };
          const report = (kind: ReportKind, filter = f) => buildReport(budget, emptyLog(), kind, filter, TODAY, rules);
          const items = (kind: ItemisedReport) => reportItems(budget, emptyLog(), kind, f, TODAY, rules);

          // Spending: by category, by payee, trends, Outflow Over Time, and the items behind them.
          const spending = last(report('spending-by-category'));
          expect(last(report('spending-by-payee')), 'by payee').toEqual(spending);
          expect(last(report('spending-trends')), 'trends').toEqual(spending);
          for (const kind of ['spending-by-category', 'spending-by-payee'] as const)
            expect(sum(items(kind).map((i) => toCents(i.amount))), `items of ${kind}`).toBe(spending.total);
          // Money moved between on-budget accounts is in no report. Totals can't show it: its two sides cancel.
          for (const kind of ['spending-by-category', 'spending-by-payee', 'income-expense'] as const)
            expect(
              items(kind).filter((i) => i.payee === 'Transfer : Savings' || i.payee === 'Transfer : Checking'),
              `on-budget transfers in ${kind}`,
            ).toEqual([]);
          for (const cumulative of [false, true]) {
            const outflow = outflowOverTime(items('spending-by-category'), {
              from: f.from,
              to: f.to,
              today: TODAY,
              firstData: null,
              cumulative,
              averageMonths: 0,
            });
            expect(toCents(outflow.total), 'Outflow Over Time').toBe(spending.total);
          }

          // Net: Income v. Expense, its two totals, and Income Breakdown.
          const ie = report('income-expense');
          const net = last(ie);
          const totalOf = (label: string) => toCents(ie.rows.find((r) => r.label === label)?.total ?? Number.NaN);
          expect(totalOf('Total Expenses'), 'Total Expenses').toBe(minus(spending.total));
          expect(totalOf('Total Income') + totalOf('Total Expenses'), 'Total Income less expenses').toBe(net.total);
          const graph = incomeBreakdown(ie);
          expect(toCents(graph.net), 'Income Breakdown').toBe(net.total);
          expect(
            toCents(graph.totalIncome) - toCents(graph.totalExpense),
            'Income Breakdown, income less spending',
          ).toBe(net.total);

          // Balances: what the on-budget accounts moved by each month is that month's net. Read from the month before.
          const accounts = { ...f, from: '2026-06', accounts: ['CHK', 'SAV'] };
          const worth = report('net-worth', accounts);
          expect(last(report('balance-over-time', accounts)).months, 'Balance Over Time').toEqual(last(worth).months);
          const balance = new Map(worth.months.map((m, i) => [m, last(worth).months[i]]));
          ie.months.forEach((m, i) => {
            // New YNAB's range starts at the first month with data; before it there is nothing.
            const before = balance.get(worth.months[worth.months.indexOf(m) - 1]) ?? 0;
            expect((balance.get(m) ?? 0) - before, `balances moved in ${m}`).toBe(net.months[i]);
          });
        }),
        { numRuns: runs(3000) },
      );
    },
    120_000,
  );
});
