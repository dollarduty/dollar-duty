// What the audit of the DD Eval plan against new YNAB's own screen found (test/fixtures/nynab/dd-eval-plan.json, read on
// app.ynab.com on 2026-12-22): Reduce Overfunding, Assigned Last Month and Average Assigned, what a month's targets ask,
// a card's payoff target in the editor, the day of a dated target, and imports still to approve.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type AutoAssign,
  autoAssignInputs,
  autoAssignOption,
  cardsOwe,
  describeTarget,
  passesFilter,
} from '../../src/engine/budget/plan';
import { readBudget } from '../../src/engine/budget/view/view';
import { parseTarget, type Target } from '../../src/engine/core/targets';
import { formOf, targetOf } from '../../src/engine/edit';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-12-22', 'nynab');
const targets: Record<string, Target> = {};
for (const [id, v] of Object.entries(made.targets)) {
  const t = parseTarget(v);
  if (t) targets[id] = t;
}
const view = readBudget(made.entities, undefined, {}, '2026-12', 'nynab', targets);
const DEC = '2026-12';
const monthOf = (month: string) => view.months.find((m) => m.month === month)!;
const all = view.groups.flatMap((g) => g.categories);
const idOf = (name: string) => all.find((c) => c.name.endsWith(name))!.id;
const progress = (name: string, month = DEC) => monthOf(month).targets![idOf(name)];
const option = (kind: AutoAssign, month: string) => autoAssignOption(kind, autoAssignInputs(view, month));
const alone = (kind: AutoAssign, name: string, month = DEC) =>
  autoAssignOption(kind, { ...autoAssignInputs(view, month), categoryIds: [idOf(name)] }, false);

const OVER: [string, number][] = [
  ['Car Replacement', 115.38],
  ['Emergency fund', 300],
  ['Everyday Card', 88.46],
  ['Pet Care', 56.8],
  ['Transportation', 56],
  ['Entertainment', 21.53],
];

describe('Reduce Overfunding', () => {
  it('takes $638.17 in December and $300.00 in each later month, as YNAB shows', () => {
    expect(option('reduce-overfunding', DEC).figure).toBe(638.17);
    for (const m of ['2027-01', '2027-02', '2027-03']) expect(option('reduce-overfunding', m).figure, m).toBe(300);
  });
  it('takes a refill’s and a balance’s money beyond their amount, and a dated balance’s beyond the month’s share', () => {
    expect(OVER.map(([name]) => [name, alone('reduce-overfunding', name).figure])).toEqual(OVER);
  });
  it('the Overfunded filter lists those six and no more', () => {
    const owed = cardsOwe(view.accounts);
    const m = monthOf(DEC);
    const listed = all
      .filter((c) => passesFilter('overfunded', m.categories[c.id], view.currency, m.targets?.[c.id], owed[c.id]))
      .map((c) => c.id);
    expect(listed.sort()).toEqual(OVER.map(([name]) => idOf(name)).sort());
  });
});

describe('Assigned Last Month and Average Assigned', () => {
  it('count what the card payment categories were assigned, as YNAB’s month panel does', () => {
    expect([DEC, '2027-01'].map((m) => option('assigned-last-month', m).figure)).toEqual([7383, 6418]);
    expect([DEC, '2027-01', '2027-02', '2027-03'].map((m) => option('average-assigned', m).figure)).toEqual([
      9561.33, 8760.92, 7784.67, 6514.99,
    ]);
  });
  it('leave the month’s spending as it was, without the cards', () => {
    expect([option('spent-last-month', DEC).figure, option('average-spent', DEC).figure]).toEqual([5340.37, 5341.94]);
    expect(idOf('Everyday Card') in option('spent-last-month', DEC).assign).toBe(false);
  });
  it('a card on its own offers what was paid to it', () => {
    const card = view.accounts.find((a) => a.name === 'Everyday Card')!;
    const paid = card.transactions
      .filter((t) => t.date.startsWith('2026-11') && t.amount > 0 && t.transferAccountId)
      .reduce((n, t) => n + t.amount, 0);
    expect(paid).toBeGreaterThan(0);
    expect(alone('spent-last-month', 'Everyday Card')).toMatchObject({ label: 'Paid Last Month', figure: paid });
    expect(alone('average-spent', 'Everyday Card').label).toBe('Average Paid');
    expect(alone('spent-last-month', 'Groceries').label).toBe('Spent Last Month');
  });
});

describe('what a month’s targets ask', () => {
  it('is a refill’s whole amount, what is left over counting as funded', () => {
    const ynab: [string, number][] = [
      ['Pet Care', 50],
      ['Transportation', 140],
      ['Entertainment', 60],
      ['Groceries', 750],
      ['Health & Personal Care', 35],
      ['Car Insurance & Registration', 68],
      ['Car Replacement', 284.62],
    ];
    expect(ynab.map(([name]) => [name, progress(name).asks])).toEqual(ynab);
    expect(progress('Health & Personal Care')).toMatchObject({ asks: 35, funded: 17.5, left: 17.5, underfunded: 17.5 });
  });
  it('adds up to YNAB’s $5,174.16 for December and $5,208.97 for January', () => {
    const total = (month: string) =>
      Object.values(monthOf(month).targets!).reduce((n, t) => n + Math.round(t.asks * 100), 0) / 100;
    expect([total(DEC), total('2027-01')]).toEqual([5174.16, 5208.97]);
  });
  it('gives a balance target’s amount, and what a card being paid off owes', () => {
    expect(['Car Replacement', 'Emergency fund', 'Vacation', 'Everyday Card'].map((n) => progress(n).balance)).toEqual([
      5000, 10000, 1000, 841.1,
    ]);
    expect(progress('Pet Care').balance).toBeUndefined();
  });
});

describe('a target as the import and the editor keep it', () => {
  const money = (n: number) => `$${n}`;
  it('keeps the day a dated target is needed by, and says it', () => {
    const t = targets[idOf('Car Insurance & Registration')];
    expect(t).toMatchObject({ targetMonth: '2027-10', day: 15 });
    expect(describeTarget(t, money, (m) => m)).toBe('Refill up to $800 each year, next by the 15th of 2027-10');
    expect(targetOf(formOf(t, view.currency), t, '2026-12-22', view.currency)).toEqual(t);
  });
  it('keeps a monthly target’s day through an edit, which is no weekday', () => {
    const t = targets[idOf('Groceries')];
    expect(formOf(t, view.currency)).toMatchObject({ day: 15, weekday: 0 });
    expect(targetOf(formOf(t, view.currency), t, '2026-12-22', view.currency)).toEqual(t);
  });
  it('a card’s payoff opens as one, asks no amount, and saves unchanged', () => {
    const t = targets[idOf('Everyday Card')];
    expect(formOf(t, view.currency)).toMatchObject({ every: 'payoff', due: '2027-12' });
    expect(targetOf(formOf(t, view.currency), t, '2026-12-22', view.currency)).toEqual(t);
    expect(targetOf({ ...formOf(t, view.currency), due: '' }, t, '2026-12-22', view.currency)).toEqual({
      problem: 'Choose the month it is due.',
    });
  });
});

describe('imports still to approve', () => {
  it('are marked for review, and the approved ones stay as entered by hand', () => {
    const rows = view.accounts.flatMap((a) => a.transactions);
    expect(
      rows
        .filter((t) => t.review === 'imported')
        .map((t) => [t.date, t.amount])
        .sort(),
    ).toEqual([
      ['2026-12-18', -38.5],
      ['2026-12-20', -52.3],
      ['2026-12-21', -71.2],
    ]);
    const sources = [...made.entities.values()].filter(
      (e) => e.entityType === 'transaction' && e.source === 'Imported',
    );
    expect(sources).toHaveLength(3);
    expect(sources.every((e) => !e.YNABID && e.accepted === false)).toBe(true);
  });
});
