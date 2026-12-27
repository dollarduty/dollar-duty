// Income Breakdown's presentation data and layout: the flows from desktop's Income v. Expense report (payees and
// positive categories to Budget, Budget to masters and subcategories, net gain/loss), its Toolkit options, and the
// mirrored right-to-left layout. Made-up figures only, as every report test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { buildReport, reportChoices, reportItems } from '../../src/engine/budget/reports/reports';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import type { Entity } from '../../src/engine/sync';
import {
  INCOME_BREAKDOWN_DEFAULTS,
  incomeBreakdown,
  itemsBehind,
  layoutIncomeBreakdown,
  nodeOfLink,
} from '../../src/desktop/model/income-breakdown';
import { defaultFilter } from '../../src/desktop/model/reports';
import { hrefOf, parseRoute } from '../../src/desktop/model/routes';

const E = [
  { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 0 },
  { entityType: 'masterCategory', entityId: 'WANTS', name: 'Wants', type: 'OUTFLOW', sortableIndex: 1 },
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
    entityId: 'REBATE',
    name: 'Rebate',
    type: 'OUTFLOW',
    masterCategoryId: 'BILLS',
    sortableIndex: 2,
  },
  {
    entityType: 'category',
    entityId: 'FUN',
    name: 'Fun',
    type: 'OUTFLOW',
    masterCategoryId: 'WANTS',
    sortableIndex: 0,
  },
  { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
  { entityType: 'payee', entityId: 'BONUS', name: 'Bonus', enabled: true },
  { entityType: 'payee', entityId: 'ADJ', name: 'Adjustment', enabled: true },
  { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
  ...(
    [
      ['T1', '2026-09-01', 1000, 'BOSS', 'Category/__ImmediateIncome__'],
      ['T2', '2026-10-02', 200, 'BONUS', 'Category/__ImmediateIncome__'],
      ['T3', '2026-10-03', -25, 'ADJ', 'Category/__ImmediateIncome__'],
      ['T4', '2026-09-10', -600, 'SHOP', 'RENT'],
      ['T5', '2026-10-11', -100, 'SHOP', 'FUEL'],
      ['T6', '2026-10-12', -50, 'SHOP', 'FUN'],
      ['T7', '2026-10-13', 20, 'SHOP', 'FUN'],
      ['T8', '2026-10-14', 40, 'SHOP', 'REBATE'],
      ['T9', '2026-10-15', -15, 'SHOP', null],
    ] as const
  ).map(([entityId, date, amount, payeeId, categoryId]) => ({
    entityType: 'transaction',
    entityId,
    accountId: 'CHK',
    date,
    amount,
    payeeId,
    categoryId,
    cleared: 'Cleared',
    accepted: true,
  })),
] as unknown as Entity[];

const TODAY = '2026-11-05';
const makeMap = (extra: Entity[] = []) => new Map([...E, ...extra].map((e) => [e.entityId, e]));
const filter = { from: '2026-09', to: '2026-10', accounts: null, categories: null, payees: null };
const reportOf = (extra: Entity[] = []) => buildReport(makeMap(extra), emptyLog(), 'income-expense', filter, TODAY);

describe('the transactions behind a flow', () => {
  const extra = [
    // A split across two groups, one line of it income; a hidden category; a payee-less paycheck; money moved on budget.
    {
      entityType: 'account',
      entityId: 'SAV',
      accountName: 'Savings',
      accountType: 'Savings',
      onBudget: true,
      sortableIndex: 1,
    },
    {
      entityType: 'category',
      entityId: 'OLD',
      name: 'Bills ` Old ` 1',
      type: 'OUTFLOW',
      masterCategoryId: 'MasterCategory/__Hidden__',
      sortableIndex: 0,
    },
    {
      entityType: 'transaction',
      entityId: 'S1',
      accountId: 'CHK',
      date: '2026-10-20',
      amount: -70.1,
      payeeId: 'SHOP',
      categoryId: 'Category/__Split__',
      cleared: 'Cleared',
      accepted: true,
      subTransactions: [
        {
          entityType: 'subTransaction',
          entityId: 'S1A',
          parentTransactionId: 'S1',
          amount: -60.05,
          categoryId: 'FUEL',
        },
        { entityType: 'subTransaction', entityId: 'S1B', parentTransactionId: 'S1', amount: -20.05, categoryId: 'FUN' },
        {
          entityType: 'subTransaction',
          entityId: 'S1C',
          parentTransactionId: 'S1',
          amount: 10,
          categoryId: 'Category/__ImmediateIncome__',
        },
      ],
    },
    {
      entityType: 'transaction',
      entityId: 'H1',
      accountId: 'CHK',
      date: '2026-10-21',
      amount: -9.99,
      payeeId: 'SHOP',
      categoryId: 'OLD',
      cleared: 'Cleared',
      accepted: true,
    },
    {
      entityType: 'transaction',
      entityId: 'N1',
      accountId: 'CHK',
      date: '2026-10-22',
      amount: 5.55,
      payeeId: null,
      categoryId: 'Category/__ImmediateIncome__',
      cleared: 'Cleared',
      accepted: true,
    },
    {
      entityType: 'transaction',
      entityId: 'X1',
      accountId: 'CHK',
      date: '2026-10-23',
      amount: -300,
      payeeId: 'Payee/Transfer:SAV',
      targetAccountId: 'SAV',
      categoryId: null,
      cleared: 'Cleared',
      accepted: true,
    },
  ] as unknown as Entity[];

  test.each([
    ['ynab4', false],
    ['ynab4', true],
    ['nynab', false],
  ] as const)(
    'add up to the figure of every node that has any (%s, positive categories together: %s)',
    (rules, groupPositive) => {
      const budget = makeMap(extra);
      const graph = incomeBreakdown(buildReport(budget, emptyLog(), 'income-expense', filter, TODAY, rules), {
        ...INCOME_BREAKDOWN_DEFAULTS,
        groupPositive,
      });
      const items = reportItems(budget, emptyLog(), 'income-expense', filter, TODAY, rules);
      const cents = (n: number) => Math.round(n * 100);
      const pressable = graph.nodes.filter((n) => n.pick);
      expect(pressable.map((n) => n.name)).toEqual(
        expect.arrayContaining([
          'Employer',
          '[No Payee]',
          'Shop',
          'Fuel',
          'Bills',
          'Negative income',
          'Uncategorized Transactions',
          groupPositive ? 'Positive categories' : 'Rebate',
        ]),
      );
      for (const node of pressable)
        expect(cents(itemsBehind(node, items).reduce((s, i) => s + i.amount, 0)), node.name).toBe(cents(node.value));
      // Budget and the net are sums of the others: nothing to list, and never offered.
      expect(
        graph.nodes
          .filter((n) => !n.pick)
          .map((n) => n.kind)
          .sort(),
      ).toEqual(['budget', 'gain']);
      expect(new Set(pressable.map((n) => n.pick)).size).toBe(pressable.length);
    },
  );

  test('a flow is about its end that is not Budget, and a group leaves out what it got back', () => {
    const graph = incomeBreakdown(reportOf());
    const items = reportItems(makeMap(), emptyLog(), 'income-expense', filter, TODAY);
    const behind = (from: string, to: string) => {
      const at = (name: string) => graph.nodes.find((n) => n.name === name)!.id;
      const link = graph.links.find((l) => l.source === at(from) && l.target === at(to))!;
      return itemsBehind(graph.nodes.find((n) => n.id === nodeOfLink(link))!, items).map((i) => [i.id, i.amount]);
    };
    expect(behind('Employer', 'Budget')).toEqual([['T1', 1000]]);
    expect(behind('Bills', 'Rent')).toEqual([['T4', 600]]);
    // Rebate is in Bills but came in, so it is not part of what Bills spent.
    expect(behind('Budget', 'Bills')).toEqual([
      ['T4', 600],
      ['T5', 100],
    ]);
    expect(behind('Budget', 'Wants')).toEqual([
      ['T6', 50],
      ['T7', -20],
    ]);
  });
});

describe('income breakdown graph', () => {
  test('income payees and positive categories flow into Budget, then masters and subcategories, then net gain', () => {
    const graph = incomeBreakdown(reportOf());
    expect([graph.totalIncome, graph.totalExpense, graph.net]).toEqual([1240, 770, 470]);
    // The negative income payee flows out of Budget, so Net is the report's Net Income.
    expect(graph.nodes.filter((n) => n.kind === 'income').map((n) => [n.name, n.value])).toEqual([
      ['Employer', 1000],
      ['Bonus', 200],
    ]);
    // Rebate is a refund: a positive category counted as income; Fun's refund nets against its spending.
    expect(graph.nodes.filter((n) => n.kind === 'positive').map((n) => [n.name, n.value])).toEqual([['Rebate', 40]]);
    // Uncategorized is one collapsed master row with no subcategory of its own.
    expect(graph.nodes.filter((n) => n.kind === 'expense').map((n) => [n.name, n.value])).toEqual([
      ['Bills', 700],
      ['Wants', 30],
      ['Negative income', 25],
      ['Uncategorized Transactions', 15],
    ]);
    expect(graph.nodes.filter((n) => n.kind === 'sub').map((n) => [n.name, n.value])).toEqual([
      ['Rent', 600],
      ['Fuel', 100],
      ['Fun', 30],
      ['Adjustment', 25],
    ]);
    const budget = graph.nodes.find((n) => n.kind === 'budget');
    expect(budget?.value).toBe(1240);
    const gain = graph.nodes.find((n) => n.kind === 'gain');
    expect([gain?.name, gain?.value, gain?.column]).toEqual(['Net gain', 470, 'master']);

    const link = (source: string, target: string) =>
      graph.links.find((l) => l.source === source && l.target === target);
    const employer = graph.nodes.find((n) => n.name === 'Employer');
    const rebate = graph.nodes.find((n) => n.name === 'Rebate');
    const bills = graph.nodes.find((n) => n.name === 'Bills');
    const rent = graph.nodes.find((n) => n.name === 'Rent');
    expect(link(employer!.id, 'budget')).toMatchObject({ value: 1000, kind: 'income', shareOf: 'income' });
    expect(link(employer!.id, 'budget')?.share).toBeCloseTo(1000 / 1240, 10);
    expect(link(rebate!.id, 'budget')).toMatchObject({ value: 40, kind: 'positive', shareOf: 'income' });
    expect(link('budget', bills!.id)).toMatchObject({ value: 700, kind: 'expense', shareOf: 'spending' });
    expect(link('budget', bills!.id)?.share).toBeCloseTo(700 / 770, 10);
    expect(link(bills!.id, rent!.id)).toMatchObject({ value: 600, kind: 'sub', shareOf: 'spending' });
    expect(link('budget', gain!.id)?.share).toBeCloseTo(470 / 1240, 10);
    // Flows into and out of Budget add up to the same amount when Net gain is shown.
    expect(graph.links.filter((l) => l.target === 'budget').reduce((s, l) => s + l.value, 0)).toBe(1240);
    expect(graph.links.filter((l) => l.source === 'budget').reduce((s, l) => s + l.value, 0)).toBe(1240);
  });

  test('Net is the Income v. Expense report’s Net Income, a negative payee and a refund included', () => {
    for (const extra of [
      [],
      [
        {
          entityType: 'transaction',
          entityId: 'T10',
          accountId: 'CHK',
          date: '2026-10-20',
          amount: -1000,
          payeeId: 'SHOP',
          categoryId: 'RENT',
          cleared: 'Cleared',
          accepted: true,
        },
      ] as unknown as Entity[],
    ]) {
      const report = reportOf(extra);
      const netIncome = report.rows.find((r) => r.label === 'Net Income');
      expect(incomeBreakdown(report).net).toBe(netIncome?.total);
    }
  });

  test('positive categories can be grouped into one source node', () => {
    const graph = incomeBreakdown(reportOf(), { ...INCOME_BREAKDOWN_DEFAULTS, groupPositive: true });
    expect(graph.nodes.filter((n) => n.kind === 'positive').map((n) => [n.name, n.value])).toEqual([
      ['Positive categories', 40],
    ]);
    expect(graph.nodes.some((n) => n.name === 'Rebate')).toBe(false);
    expect(graph.links.filter((l) => l.kind === 'positive')).toHaveLength(1);
    expect(graph.totalIncome).toBe(1240);
  });

  test('hiding subcategories keeps the masters and drops only the master-to-subcategory layer', () => {
    const graph = incomeBreakdown(reportOf(), { ...INCOME_BREAKDOWN_DEFAULTS, showSubcategories: false });
    expect(graph.nodes.filter((n) => n.kind === 'sub')).toEqual([]);
    expect(graph.links.filter((l) => l.kind === 'sub')).toEqual([]);
    expect(graph.nodes.filter((n) => n.kind === 'expense').map((n) => n.value)).toEqual([700, 30, 25, 15]);
    expect(graph.nodes.find((n) => n.kind === 'gain')?.value).toBe(470);
  });

  test('hiding income or expenses and net leaves only the flows chosen', () => {
    const noExpense = incomeBreakdown(reportOf(), { ...INCOME_BREAKDOWN_DEFAULTS, showExpense: false, showNet: false });
    expect(noExpense.nodes.map((n) => n.kind)).toEqual(['income', 'income', 'positive', 'budget']);
    expect(noExpense.links.every((l) => l.target === 'budget')).toBe(true);
    // Without net gain the Budget bar still carries the larger side of its flows (income here).
    expect(noExpense.nodes.find((n) => n.kind === 'budget')?.value).toBe(1240);

    const noNet = incomeBreakdown(reportOf(), { ...INCOME_BREAKDOWN_DEFAULTS, showNet: false });
    expect(noNet.nodes.some((n) => n.kind === 'gain' || n.kind === 'loss')).toBe(false);
    expect(noNet.links.filter((l) => l.source === 'budget').reduce((s, l) => s + l.value, 0)).toBe(770);

    const none = incomeBreakdown(reportOf(), { ...INCOME_BREAKDOWN_DEFAULTS, showIncome: false, showExpense: false });
    expect(none.nodes).toEqual([]);
    expect(none.links).toEqual([]);
    expect([none.totalIncome, none.totalExpense, none.net]).toEqual([1240, 770, 470]);
  });

  test('when spending is more than income, Net loss flows into Budget and Budget pays for the spending', () => {
    const extra = [
      {
        entityType: 'transaction',
        entityId: 'T10',
        accountId: 'CHK',
        date: '2026-10-20',
        amount: -1000,
        payeeId: 'SHOP',
        categoryId: 'RENT',
        cleared: 'Cleared',
        accepted: true,
      },
    ] as unknown as Entity[];
    const graph = incomeBreakdown(reportOf(extra));
    expect([graph.totalIncome, graph.totalExpense, graph.net]).toEqual([1240, 1770, -530]);
    const loss = graph.nodes.find((n) => n.kind === 'loss');
    expect([loss?.name, loss?.value, loss?.column]).toEqual(['Net loss', 530, 'source']);
    const link = graph.links.find((l) => l.kind === 'loss');
    expect(link).toMatchObject({ source: loss?.id, target: 'budget', value: 530, shareOf: 'spending' });
    expect(link?.share).toBeCloseTo(530 / 1770, 10);
    expect(graph.links.filter((l) => l.target === 'budget').reduce((s, l) => s + l.value, 0)).toBe(1770);
    expect(graph.links.filter((l) => l.source === 'budget').reduce((s, l) => s + l.value, 0)).toBe(1770);
  });

  test('reads the report on both rules: nYNAB leaves out starting balances and card payment categories; YNAB4 counts them', () => {
    const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
    const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');
    const november = {
      ...defaultFilter(reportChoices(made.entities, emptyLog(), '2026-11-21')),
      from: '2026-11',
      to: '2026-11',
    };
    const graph = (rules: 'ynab4' | 'nynab') =>
      incomeBreakdown(buildReport(made.entities, emptyLog(), 'income-expense', november, '2026-11-21', rules));
    const nynab = graph('nynab');
    const ynab4 = graph('ynab4');
    expect(nynab.nodes.some((n) => n.name === 'Starting Balance')).toBe(false);
    expect(ynab4.nodes.find((n) => n.name === 'Starting Balance')?.value).toBe(10650);
    expect(nynab.nodes.some((n) => n.name === 'Test Card')).toBe(false);
    expect(ynab4.nodes.find((n) => n.name === 'Test Card')?.value).toBe(500);
    // The refund in a positive category counts as income in both.
    expect(nynab.nodes.find((n) => n.name === 'T19-refund-over')).toMatchObject({ kind: 'positive', value: 60 });
  });
});

describe('income breakdown layout', () => {
  test('places the columns in reading order and mirrors them, with their labels, in right-to-left', () => {
    const graph = incomeBreakdown(reportOf());
    const ltr = layoutIncomeBreakdown(graph, 1000, false);
    const rtl = layoutIncomeBreakdown(graph, 1000, true);
    const columnX = (layout: typeof ltr, column: string) => {
      const n = layout.nodes.find((x) => x.column === column);
      return n?.x ?? Number.NaN;
    };
    expect(columnX(ltr, 'source')).toBeLessThan(columnX(ltr, 'budget'));
    expect(columnX(ltr, 'budget')).toBeLessThan(columnX(ltr, 'master'));
    expect(columnX(ltr, 'master')).toBeLessThan(columnX(ltr, 'sub'));
    expect(columnX(rtl, 'source')).toBeGreaterThan(columnX(rtl, 'budget'));
    expect(columnX(rtl, 'budget')).toBeGreaterThan(columnX(rtl, 'master'));
    expect(columnX(rtl, 'master')).toBeGreaterThan(columnX(rtl, 'sub'));
    expect(ltr.height).toBeGreaterThanOrEqual(360);
    expect(rtl.height).toBe(ltr.height);

    for (const node of ltr.nodes) {
      const mirrored = rtl.nodes.find((n) => n.id === node.id)!;
      expect(mirrored.x).toBeCloseTo(1000 - node.x - node.width, 6);
      expect(mirrored.y).toBeCloseTo(node.y, 6);
      expect(mirrored.height).toBeCloseTo(node.height, 6);
      expect(mirrored.label.anchor).toBe(
        node.label.anchor === 'start' ? 'end' : node.label.anchor === 'end' ? 'start' : 'middle',
      );
    }
    expect(ltr.nodes.find((n) => n.kind === 'income')?.label.anchor).toBe('end');
    expect(ltr.nodes.find((n) => n.kind === 'sub')?.label.anchor).toBe('start');
    expect(ltr.nodes.find((n) => n.kind === 'budget')?.label.anchor).toBe('middle');

    // A flow's ribbon leaves the source's edge facing Budget, which swaps sides in right-to-left.
    const source = ltr.nodes.find((n) => n.kind === 'income')!;
    const link = ltr.links.find((l) => l.source === source.id)!;
    const rtlSource = rtl.nodes.find((n) => n.id === source.id)!;
    const rtlLink = rtl.links.find((l) => l.id === link.id)!;
    const startX = (d: string) => Number(/^M (-?[\d.]+)/.exec(d)?.[1]);
    expect(startX(link.d)).toBeCloseTo(source.x + source.width, 1);
    expect(startX(rtlLink.d)).toBeCloseTo(rtlSource.x, 1);
    expect(link.d).not.toBe(rtlLink.d);
  });
});

describe('income breakdown route', () => {
  test('the tab survives a reload and a shared link', () => {
    const route = { page: 'reports' as const, tab: 'income-breakdown' as const };
    const [path, query] = hrefOf(route).split('?');
    expect(path).toBe('/reports/income-breakdown');
    expect(parseRoute(path, query)).toEqual(route);
  });
});
