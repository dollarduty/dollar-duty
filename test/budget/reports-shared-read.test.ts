// The Reports tab asks for a dozen reports as it opens. They share one fold and read of the budget
// (src/engine/budget/reports/reports.ts foldOnce), which must save the work without ever giving an old or altered figure.
import { describe, expect, it } from 'vitest';
import { emptyLog, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { record } from '../../src/engine/budget/changes/record';
import {
  buildReport,
  type ReportFilter,
  type ReportKind,
  reportChoices,
  reportItems,
} from '../../src/engine/budget/reports/reports';
import type { Rules } from '../../src/engine/core/math';
import { HIDDEN_MASTER } from '../../src/engine/core/schema';
import type { Entity } from '../../src/engine/sync';

const TODAY = '2026-10-26';
const ALL: ReportFilter = { from: '2026-09', to: '2026-10', accounts: null, categories: null, payees: null };
const KINDS: ReportKind[] = [
  'spending-by-category',
  'spending-by-payee',
  'spending-trends',
  'income-expense',
  'net-worth',
  'balance-over-time',
];
const tx = (entityId: string, date: string, amount: number, categoryId: string, payeeId: string) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'ACC',
  cleared: 'Uncleared',
  accepted: true,
  date,
  amount,
  categoryId,
  payeeId,
});

const rows = () =>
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
      entityType: 'masterCategory',
      entityId: HIDDEN_MASTER,
      name: 'Hidden Categories',
      type: 'OUTFLOW',
      sortableIndex: -1073741824,
    },
    { entityType: 'masterCategory', entityId: 'EVERYDAY', name: 'Everyday', type: 'OUTFLOW', sortableIndex: 1 },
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
      entityId: 'OLD',
      name: 'Everyday ` Old ` EVERYDAY',
      type: 'OUTFLOW',
      masterCategoryId: HIDDEN_MASTER,
      sortableIndex: 1,
    },
    { entityType: 'payee', entityId: 'SHOP', name: 'Shop', enabled: true },
    { entityType: 'payee', entityId: 'BOSS', name: 'Employer', enabled: true },
    tx('S1', '2026-09-05', -20, 'FOOD', 'SHOP'),
    tx('O1', '2026-10-02', -40.5, 'FOOD', 'SHOP'),
    tx('O2', '2026-10-04', -10, 'OLD', 'SHOP'),
    tx('O3', '2026-10-01', 2000, 'Category/__ImmediateIncome__', 'BOSS'),
    { entityType: 'monthlyBudget', entityId: 'MB/2026-09', month: '2026-09-01' },
    { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01' },
  ].map((e) => [e.entityId, e as unknown as Entity] as const);

/** A budget as synced that counts how often all of it is read through. */
class Counted extends Map<string, Entity> {
  passes = 0;
  override [Symbol.iterator]() {
    this.passes++;
    return super[Symbol.iterator]();
  }
}
const budget = () => new Counted(rows());

let n = 0;
const ids: Ids = { entityId: () => `NEW-${n++}`, actId: () => `ACT-${n++}`, now: () => Date.UTC(2026, 9, 26) };
const renamed = (synced: Map<string, Entity>, name: string): Log => {
  const out = record(emptyLog(), { editCategory: 'FOOD', set: { name } }, synced, ids);
  expect(out.log.steps.length).toBeGreaterThan(0);
  return out.log;
};
const labels = (synced: Map<string, Entity>, log: Log) =>
  buildReport(synced, log, 'spending-by-category', ALL, TODAY).rows.flatMap((r) => r.children.map((c) => c.label));

/** Everything the Reports tab may ask, in one go. */
const askAll = (of: () => Map<string, Entity>, rules?: Rules) => [
  reportChoices(of(), emptyLog(), TODAY, rules),
  ...KINDS.map((k) => buildReport(of(), emptyLog(), k, ALL, TODAY, rules)),
  ...KINDS.map((k) =>
    buildReport(of(), emptyLog(), k, { ...ALL, from: '2026-10', categories: ['FOOD'] }, TODAY, rules),
  ),
  reportItems(of(), emptyLog(), 'spending-by-category', ALL, TODAY, rules),
];

describe('reports asked for together', () => {
  it('read the budget through once', () => {
    const synced = budget();
    askAll(() => synced);
    askAll(() => synced, 'nynab');
    expect(synced.passes).toBe(1);
  });

  it.each<Rules | undefined>([undefined, 'ynab4', 'nynab'])(
    'say what each says of a budget read for it alone, asked twice over, rules %s',
    (rules) => {
      const synced = budget();
      const alone = askAll(budget, rules);
      // The other rules first, so a read made for them is there to be wrongly taken.
      askAll(() => synced, rules === 'nynab' ? 'ynab4' : 'nynab');
      expect(askAll(() => synced, rules)).toEqual(alone);
      expect(askAll(() => synced, rules)).toEqual(alone);
    },
  );

  it('show a change waiting on this phone at once, and its undoing', () => {
    const synced = budget();
    expect(labels(synced, emptyLog())).toContain('Groceries');
    const log = renamed(synced, 'Food');
    expect(labels(synced, log)).toContain('Food');
    expect(labels(synced, renamed(synced, 'Meals'))).toContain('Meals');
    expect(labels(synced, emptyLog())).toContain('Groceries');
  });

  it('share the read though the log comes afresh from storage each time', () => {
    const synced = budget();
    const kept = JSON.stringify(renamed(synced, 'Food'));
    synced.passes = 0;
    for (const _ of KINDS) labels(synced, JSON.parse(kept));
    expect(synced.passes).toBe(1);
  });

  it('read a newly synced budget anew', () => {
    const before = budget();
    labels(before, emptyLog());
    const after = new Counted([...rows(), ['O9', tx('O9', '2026-10-20', -9.5, 'FOOD', 'SHOP') as unknown as Entity]]);
    const total = (m: Map<string, Entity>) =>
      buildReport(m, emptyLog(), 'spending-by-category', ALL, TODAY).rows.at(-1)?.total;
    expect([total(before), total(after)]).toEqual([70.5, 80]);
  });
});
