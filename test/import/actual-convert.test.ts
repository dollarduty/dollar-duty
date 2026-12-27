// An Actual Budget export made into a YNAB 4 budget (src/engine/import/actual-convert.ts), from budgets made with Actual's
// own code (test/fixtures/actual): the figures Actual gave are the ones to match, but for money held by hand and
// transactions with no category, which must account for every difference.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { computeBudget } from '../../src/engine/core/math';
import { IMMEDIATE_INCOME, UNCATEGORIZED } from '../../src/engine/core/schema';
import {
  type ActualBudget,
  type ActualTransaction,
  actualToNynab,
  nynabFormats,
  nynabToBudget,
  readImportFile,
} from '../../src/engine/import';
import { repeats } from '../../src/engine/import/actual-convert';
import { MemoryIO, openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-12-22';
const read = (file: string) => readFileSync(new URL(`../fixtures/actual/${file}`, import.meta.url));

type Figures = {
  ids: Record<string, string>;
  accounts: Record<string, number>;
  months: {
    month: string;
    toBudget: number;
    forNextMonth: number;
    categories: Record<string, [number, number, number]>;
  }[];
};
async function fixture(kind: 'envelope' | 'tracking'): Promise<{ src: ActualBudget; theirs: Figures }> {
  const { actual } = await readImportFile(new Uint8Array(read(`${kind}.zip`)), 'export.zip');
  if (!actual) throw new Error('The fixture is not read as an Actual export');
  return { src: actual, theirs: JSON.parse(read(`${kind}.json`).toString()) };
}
const convert = (src: ActualBudget, types?: Parameters<typeof actualToNynab>[2]) =>
  nynabToBudget(actualToNynab(src, TODAY, types), FORMATS, TODAY);

/** A budget of two on-budget accounts and one off, with one expense and one income category, holding `transactions`. */
function small(
  transactions: (Partial<ActualTransaction> & { id: string; accountId: string; amount: number })[],
  more: Partial<ActualBudget> = {},
): ActualBudget {
  const account = (id: string, offBudget = false) => ({
    id,
    name: id,
    offBudget,
    closed: false,
    sortOrder: null,
    lastReconciled: null,
  });
  return {
    name: 'Small',
    preferences: {
      budgetType: 'envelope',
      currencyCode: null,
      numberFormat: null,
      dateFormat: null,
      hideFraction: false,
    },
    accounts: [account('Bank'), account('Pocket'), account('Shares', true)],
    categoryGroups: [
      { id: 'g', name: 'Daily', isIncome: false, hidden: false, sortOrder: 1 },
      { id: 'i', name: 'Income', isIncome: true, hidden: false, sortOrder: 1 },
    ],
    categories: [
      { id: 'food', groupId: 'g', name: 'Food', isIncome: false, hidden: false, sortOrder: 1 },
      { id: 'pay', groupId: 'i', name: 'Pay', isIncome: true, hidden: false, sortOrder: 1 },
    ],
    payees: [{ id: 'shop', name: 'Shop' }],
    transactions: transactions.map((t) => ({
      date: '2026-12-03',
      payeeId: null,
      categoryId: null,
      memo: '',
      cleared: true,
      reconciled: false,
      startingBalance: false,
      transferId: null,
      transferAccountId: null,
      importedId: null,
      importedPayee: null,
      scheduleId: null,
      isSplit: false,
      splits: [],
      ...t,
    })),
    budgeted: [],
    buffered: [],
    firstMonth: '2026-11',
    notes: {},
    schedules: [],
    unread: { rules: 0, templates: 0, payeeLocations: 0 },
    ...more,
  };
}

describe('importing an Actual Budget export', () => {
  it('has Actual’s own balance in every account, and its figures in every month but for held and uncategorized money', async () => {
    const { src, theirs } = await fixture('envelope');
    const made = convert(src);
    expect(made.report.problems).toEqual([]);
    expect(made.report.ok).toBe(true);
    const numbers = computeBudget(made.entities.values(), 2, '2027-02');
    for (const [id, balance] of Object.entries(theirs.accounts))
      expect(numbers.accounts.get(id.toUpperCase())?.working).toBe(balance);

    const category = new Map(
      [...made.entities.values()]
        .filter((e) => e.entityType === 'category')
        .map((e) => [String(e.name).split(' ` ')[1] ?? String(e.name), e.entityId]),
    );
    const idOf = new Map(src.categories.map((c) => [c.id, category.get(c.name)]));
    let compared = 0;
    for (const m of theirs.months.filter((m) => m.month >= '2026-06')) {
      const mine = numbers.months.find((x) => x.month === m.month);
      for (const [id, [budgeted, , balance]] of Object.entries(m.categories)) {
        expect(mine?.categories.get(idOf.get(id) ?? ''), `${m.month} ${id}`).toMatchObject({ budgeted, balance });
        compared++;
      }
      // 33.33 spent in August with no category: YNAB 4 takes it off September's Available to Budget, and Actual never does.
      const uncategorized = m.month > '2026-08' ? -3333 : 0;
      expect(mine?.available, m.month).toBe(m.toBudget + m.forNextMonth + uncategorized);
      expect(mine?.categories.get(UNCATEGORIZED)?.balance).toBe(
        m.month === '2026-08' ? -3333 : m.month >= '2026-10' ? 1200 : 0,
      );
    }
    expect(compared).toBe(9 * 7);
    expect(made.report.walks.map((w) => [w.month, w.lines])).toEqual([
      ['2026-12', [{ kind: 'uncategorized', amount: -33.33 }]],
      ['2027-01', [{ kind: 'uncategorized', amount: -33.33 }]],
    ]);
  });

  it('keeps notes, the income category’s name, and says what is left out', async () => {
    const { src } = await fixture('envelope');
    const { entities, report } = convert(src);
    const all = [...entities.values()];
    expect(all.find((e) => e.name === 'Groceries')?.note).toBe('Shop on Fridays\n#template 220');
    expect(all.find((e) => e.name === 'Bills')?.note).toBe('All fixed');
    expect(all.find((e) => e.accountName === 'Visa')?.note).toBe('Pay on the 25th');
    expect(entities.get('MB/2026-07')?.note).toBe('Holiday month');
    // A card's starting debt is income below zero in Actual, and stays so: no Pre-YNAB Debt category is made.
    const opening = all.find((e) => e.entityType === 'transaction' && e.amount === -420.55);
    expect(opening).toMatchObject({ categoryId: IMMEDIATE_INCOME, memo: null });
    expect(all.filter((e) => e.entityType === 'transaction' && e.memo === 'Salary').length).toBe(6);
    expect(report.dropped.join('\n')).toMatch(/3 schedules: “First Friday”.*“Every 5 weeks”.*“Ends”/);
    expect(report.dropped.join('\n')).toMatch(/1 rule /);
    expect(report.changed.join('\n')).toMatch(/held for later in 2 months/);
  });

  it('gives accounts the types chosen, with the same figures', async () => {
    const { src, theirs } = await fixture('envelope');
    const made = convert(src, { [theirs.ids.visa]: 'CreditCard', [theirs.ids.loan]: 'Mortgage' });
    expect(made.report.problems).toEqual([]);
    expect(made.entities.get(theirs.ids.visa.toUpperCase())?.accountType).toBe('CreditCard');
    expect(made.entities.get(theirs.ids.loan.toUpperCase())?.accountType).toBe('Mortgage');
    expect(made.entities.get(theirs.ids.checking.toUpperCase())?.accountType).toBe('Checking');
    expect(made.report.months).toEqual(convert(src).report.months);
  });

  it('brings a tracking budget in with nothing budgeted', async () => {
    const { src, theirs } = await fixture('tracking');
    const made = convert(src);
    expect(made.report).toMatchObject({ ok: true, months: [], categories: [], walks: [] });
    expect([...made.entities.values()].filter((e) => e.entityType === 'monthlyCategoryBudget' && e.budgeted)).toEqual(
      [],
    );
    const { accounts } = computeBudget(made.entities.values(), 2);
    for (const [id, balance] of Object.entries(theirs.accounts))
      expect(accounts.get(id.toUpperCase())?.working).toBe(balance);
    expect(made.report.changed[0]).toMatch(/tracking budget/);
  });

  it('is written as files the YNAB4 validator passes, and desktop reads the same balances', async () => {
    const { src, theirs } = await fixture('envelope');
    const store = new MemoryIO();
    const io = new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true, schedules: true } });
    const origin = new Origin(store);
    const budget = createBudget(origin.tab(io));
    const path = await budget.importBudget(
      importSource({ name: 'From Actual', budget: actualToNynab(src, TODAY), formats: FORMATS }),
    );
    const desktop = await openFolder(store, path, { as: 'desktop' });
    const { accounts } = computeBudget(desktop.entities.values(), 2);
    for (const [id, balance] of Object.entries(theirs.accounts))
      expect(accounts.get(id.toUpperCase())?.working).toBe(balance);
    await budget.open(path);
    expect(budget.view()).toMatchObject({ loaded: true, device: 'A', waiting: 0 });
  });

  it('is refused when a month wouldn’t come out as Actual has it', async () => {
    const { src } = await fixture('envelope');
    const plan = actualToNynab(src, TODAY);
    plan.months[2].to_be_budgeted += 10;
    expect(nynabToBudget(plan, FORMATS, TODAY).report.problems.join()).toMatch(
      /wouldn’t come out as Actual has them in 1 month \(2026-08\)/,
    );
  });
});

describe('an Actual transfer YNAB4 can’t hold', () => {
  const pair = (a: Partial<ActualTransaction>, b: Partial<ActualTransaction>) =>
    small([
      { id: 'a', accountId: 'Bank', amount: -500, transferId: 'b', transferAccountId: 'Pocket', ...a },
      { id: 'b', accountId: 'Pocket', amount: 500, transferId: 'a', transferAccountId: 'Bank', ...b },
    ]);
  const transfers = (src: ActualBudget) => {
    const made = convert(src);
    expect(made.report.problems).toEqual([]);
    return {
      made,
      linked: [...made.entities.values()].filter((e) => e.entityType === 'transaction' && e.transferTransactionId),
    };
  };

  it('is linked when its sides are alike, and has one date when only that differs', () => {
    expect(transfers(pair({}, {})).linked).toHaveLength(2);
    const { made, linked } = transfers(pair({ date: '2026-11-30' }, { date: '2026-12-02' }));
    expect(linked.map((e) => e.date)).toEqual(['2026-11-30', '2026-11-30']);
    expect(made.report.changed.join()).toMatch(/1 transfer had a different date/);
  });

  it('comes in as two plain transactions, with its money and category where they were', () => {
    const split = {
      id: 's',
      amount: 500,
      categoryId: 'food',
      payeeId: null,
      memo: '',
      cleared: true,
      reconciled: false,
      transferId: null,
      transferAccountId: null,
    };
    for (const src of [
      pair({ amount: -600 }, {}),
      pair({ categoryId: 'food' }, {}),
      pair({}, { transferId: null }),
      pair({ transferId: 'gone' }, { transferId: 'gone too' }),
      pair({}, { isSplit: true, splits: [split] }),
    ]) {
      const { made, linked } = transfers(src);
      expect(linked).toEqual([]);
      expect(made.report.changed.join()).toMatch(/came in as plain transactions/);
      expect([...made.entities.values()].some((e) => e.entityType === 'payee' && e.name === 'Pocket')).toBe(true);
    }
  });

  it('keeps the budget side’s category when the money leaves the budget', () => {
    const src = pair({ categoryId: 'food', transferAccountId: 'Shares' }, { accountId: 'Shares' });
    expect(transfers(src).linked).toHaveLength(2);
    expect(convert(src).report.months).toEqual([]);
  });
});

describe('what else Actual allows', () => {
  it('counts a split as the total of its lines, as Actual does', () => {
    const line = (id: string, amount: number) => ({
      id,
      amount,
      categoryId: 'food',
      payeeId: null,
      memo: '',
      cleared: true,
      reconciled: false,
      transferId: null,
      transferAccountId: null,
    });
    const made = convert(
      small([{ id: 'a', accountId: 'Bank', amount: -1000, isSplit: true, splits: [line('x', -300), line('y', -400)] }]),
    );
    expect(made.report).toMatchObject({ ok: true });
    expect(made.report.accounts.find((a) => a.name === 'Bank')?.ours.cleared).toBe(-7);
    expect(made.report.changed.join()).toMatch(/1 split whose lines/);
  });

  it('gives a split the payee Actual moved to its lines, and a line paid to someone else says who in its memo', () => {
    const line = (id: string, payeeId: string | null, more: object = {}) => ({
      id,
      amount: -500,
      categoryId: 'food',
      payeeId,
      memo: '',
      cleared: true,
      reconciled: false,
      transferId: null,
      transferAccountId: null,
      ...more,
    });
    const split = (id: string, splits: ReturnType<typeof line>[], more: object = {}) => ({
      id,
      accountId: 'Bank',
      amount: -500 * splits.length,
      isSplit: true,
      splits,
      ...more,
    });
    const payees = [
      { id: 'shop', name: 'Shop' },
      { id: 'cafe', name: 'Cafe' },
    ];
    const made = convert(
      small(
        [
          split('same', [line('a', 'shop'), line('b', 'shop', { memo: 'Bread' })]),
          split('mixed', [line('c', 'shop', { memo: 'Soap' }), line('d', 'cafe', { memo: 'Tea' }), line('e', 'cafe')]),
          split('own', [line('f', 'cafe'), line('g', null)], { payeeId: 'shop' }),
          split('transfer', [
            line('h', null, { transferAccountId: 'Pocket', transferId: 'to', categoryId: null }),
            line('i', 'cafe'),
          ]),
          { id: 'to', accountId: 'Pocket', amount: 500, transferId: 'h', transferAccountId: 'Bank' },
          split('none', [line('j', null), line('k', null)]),
        ],
        { payees },
      ),
    );
    expect(made.report).toMatchObject({ ok: true, problems: [] });
    const all = [...made.entities.values()];
    const name = new Map(all.filter((e) => e.entityType === 'payee').map((e) => [e.entityId, e.name]));
    const splits = all.filter((e) => e.entityType === 'transaction' && e.categoryId === 'Category/__Split__');
    const seen = splits.map((t) => [
      name.get(String(t.payeeId)) ?? null,
      (t.subTransactions as { memo?: string | null }[]).map((e) => e.memo || null).sort(),
    ]);
    expect(seen).toHaveLength(5);
    expect(seen).toEqual(
      expect.arrayContaining([
        ['Shop', ['Bread', null]],
        ['Shop', ['Cafe', 'Cafe - Tea', 'Soap']],
        ['Shop', ['Cafe', null]],
        ['Cafe', [null, null]],
        [null, [null, null]],
      ]),
    );
    expect(made.report.changed.join()).toMatch(/its name is at the front of the memo, on 3 lines/);
    expect(made.report.dropped.join()).not.toMatch(/Payees of/);
  });

  it('keeps overspending on a category only in the months Actual does', () => {
    const src = small(
      [
        { id: 'a', accountId: 'Bank', amount: -1000, categoryId: 'food', date: '2026-10-05' },
        { id: 'p', accountId: 'Bank', amount: 5000, categoryId: 'pay', date: '2026-10-01' },
      ],
      {
        firstMonth: '2026-10',
        budgeted: [{ month: '2026-10', categoryId: 'food', amount: 0, carryover: true }],
      },
    );
    const made = convert(src);
    expect(made.report).toMatchObject({ ok: true, months: [], categories: [] });
    const food = [...made.entities.values()]
      .filter((e) => e.entityType === 'monthlyCategoryBudget' && e.overspendingHandling)
      .map((e) => [e.entityId.slice(4, 11), e.overspendingHandling]);
    expect(food).toEqual([
      ['2026-10', 'Confined'],
      ['2026-11', 'AffectsBuffer'],
    ]);
  });

  it('leaves out what was budgeted before Actual’s first month, and uses the device’s currency when Actual has none', () => {
    const src = small([{ id: 'p', accountId: 'Bank', amount: 5000, categoryId: 'pay' }], {
      budgeted: [{ month: '2025-01', categoryId: 'food', amount: 700, carryover: false }],
    });
    const made = convert(src);
    expect(made.report).toMatchObject({ ok: true, months: [] });
    expect(made.report.dropped.join()).toMatch(/before 2026-08/);
    expect(nynabFormats(actualToNynab(src, TODAY), 'en-GB').formats?.currencyLocale).toBe('en_GB');
  });
});

describe('what the import must not get wrong', () => {
  const YEN = { currencyLocale: 'ja_JP', dateLocale: 'ja_JP' };
  it('refuses a number format that would round the money, even where the rounded sums agree', () => {
    const src = small(
      [
        { id: 'p', accountId: 'Bank', amount: 100040, categoryId: 'pay' },
        { id: 'f', accountId: 'Bank', amount: -20030, categoryId: 'food' },
      ],
      { budgeted: [{ month: '2026-12', categoryId: 'food', amount: 20030, carryover: false }] },
    );
    expect(nynabToBudget(actualToNynab(src, TODAY), YEN, TODAY).report.problems.join()).toMatch(
      /3 amounts can’t be written in this number format, which has no decimal places/,
    );
    const whole = small([{ id: 'p', accountId: 'Bank', amount: 100000, categoryId: 'pay' }]);
    const made = nynabToBudget(actualToNynab(whole, TODAY), YEN, TODAY);
    expect(made.report.ok).toBe(true);
    expect(made.report.accounts[0].ours.cleared).toBe(1000);
  });

  it('counts what was budgeted from three months before today when the first transaction is further ahead', () => {
    const src = small([{ id: 'p', accountId: 'Bank', amount: 5000, categoryId: 'pay', date: '2027-06-01' }], {
      firstMonth: '2027-06',
      budgeted: [{ month: '2026-12', categoryId: 'food', amount: 700, carryover: false }],
    });
    const made = convert(src);
    expect(made.report).toMatchObject({ ok: true, dropped: [], months: [] });
    expect(
      [...made.entities.values()].find((e) => e.entityType === 'monthlyCategoryBudget' && e.budgeted === 7)?.entityId,
    ).toContain('2026-12');
  });

  it('keeps overspending on a category from a month ahead', () => {
    const src = small([{ id: 'p', accountId: 'Bank', amount: 5000, categoryId: 'pay' }], {
      budgeted: ['2027-03', '2027-04'].map((month) => ({ month, categoryId: 'food', amount: 0, carryover: true })),
    });
    const set = [...convert(src).entities.values()].filter(
      (e) => e.entityType === 'monthlyCategoryBudget' && e.overspendingHandling,
    );
    expect(set.map((e) => [e.entityId.slice(4, 11), e.overspendingHandling])).toEqual([['2027-03', 'Confined']]);
  });

  it('keeps an income category’s name on a transfer into the budget, whichever side comes first', () => {
    for (const [off, on] of [
      ['a', 'b'],
      ['b', 'a'],
    ]) {
      const made = convert(
        small([
          { id: off, accountId: 'Shares', amount: -500, transferId: on, transferAccountId: 'Bank', memo: 'Sold' },
          {
            id: on,
            accountId: 'Bank',
            amount: 500,
            categoryId: 'pay',
            transferId: off,
            transferAccountId: 'Shares',
            memo: 'Sold',
          },
        ]),
      );
      expect(made.report.ok).toBe(true);
      expect([...made.entities.values()].filter((e) => e.entityType === 'transaction').map((e) => e.memo)).toEqual([
        'Pay - Sold',
        'Pay - Sold',
      ]);
      expect(made.report.changed.join()).not.toMatch(/different memo/);
    }
  });

  const rent = {
    id: 'rent',
    name: 'Rent',
    accountId: 'Bank',
    payeeId: 'shop',
    transferAccountId: null,
    amount: -120000,
    amountKind: 'is' as const,
    categoryId: 'food',
    memo: '',
    hasSplits: false,
    dateExact: false,
    posts: false,
  };
  const monthly = (start: string) => ({ frequency: 'monthly' as const, start });
  /** The budget with one schedule, and its payment of the day given. */
  const due = (schedule: object, paidOn?: string) => {
    const made = convert(
      small(
        [
          { id: 'p', accountId: 'Bank', amount: 500000, categoryId: 'pay' },
          ...(paidOn
            ? [{ id: 'r', accountId: 'Bank', amount: -120000, categoryId: 'food', date: paidOn, scheduleId: 'rent' }]
            : []),
        ],
        { schedules: [{ ...rent, date: null, nextDate: null, ...schedule }] },
      ),
    );
    expect(made.report.ok).toBe(true);
    return {
      dates: [...made.entities.values()].filter((e) => e.entityType === 'scheduledTransaction').map((e) => e.date),
      report: made.report,
    };
  };

  it('never enters a payment twice: a schedule already paid starts at the one after', () => {
    const today = { date: monthly('2026-01-22'), nextDate: TODAY };
    expect(due(today).dates).toEqual([TODAY]);
    expect(due(today, TODAY).dates).toEqual(['2027-01-22']);
    // Up to 2 days early counts as paid, unless its date is exact or Actual enters it by itself.
    const soon = { date: monthly('2026-01-23'), nextDate: '2026-12-23' };
    expect(due(soon, '2026-12-21').dates).toEqual(['2027-01-23']);
    expect(due({ ...soon, posts: true }, '2026-12-21').dates).toEqual(['2026-12-23']);
    expect(due({ ...soon, dateExact: true }, '2026-12-21').dates).toEqual(['2026-12-23']);
    expect(due(soon, '2026-11-23').dates).toEqual(['2026-12-23']);
    const once = due({ date: '2026-12-23', nextDate: '2026-12-23' }, TODAY);
    expect(once.dates).toEqual([]);
    expect(once.report.dropped.join()).toMatch(/“Rent” is paid/);
  });

  it('says when one due today will change a balance as the budget opens', () => {
    const today = { date: monthly('2026-01-22'), nextDate: TODAY, posts: true };
    expect(due(today).report.changed.join()).toMatch(/“Rent” is due today and isn’t paid: YNAB4 enters it/);
    expect(due(today, TODAY).report.changed.join()).not.toMatch(/due today/);
    expect(due({ ...today, posts: false }).report.changed.join()).not.toMatch(/due today/);
    expect(due({ date: monthly('2026-01-23'), nextDate: '2026-12-23', posts: true }).report.changed.join()).not.toMatch(
      /due today/,
    );
  });

  it('leaves one that only reminds due from the day it was missed, and says which those are', () => {
    const missed = due({ date: monthly('2026-01-20'), nextDate: '2026-12-20' });
    expect(missed.dates).toEqual(['2026-12-20']);
    expect(missed.report.changed.join()).toMatch(/1 schedule only reminds you here too.*“Rent”/);
    expect(due({ date: '2026-12-20', nextDate: '2026-12-20' }).dates).toEqual(['2026-12-20']);
    // Moved off a weekend in Actual: 20 December 2026 is a Sunday.
    expect(
      due({
        date: { ...monthly('2026-01-20'), skipWeekend: true, weekendSolveMode: 'after' as const },
        nextDate: '2026-12-21',
      }).dates,
    ).toEqual(['2026-12-20']);
    expect(due({ date: monthly('2026-01-22'), nextDate: TODAY, posts: true }).report.changed.join()).not.toMatch(
      /remind/,
    );
  });

  it('says when a payment was missed', () => {
    const { dates, report } = due({ date: monthly('2026-01-20'), nextDate: '2026-12-20', posts: true });
    expect(dates).toEqual(['2027-01-20']);
    expect(report.changed.join()).toMatch(/“Rent” was due 2026-12-20 and isn’t paid: it comes in from 2027-01-20/);
  });
});

describe('an Actual schedule in YNAB4', () => {
  const monthly = (more: object = {}) => ({ frequency: 'monthly' as const, start: '2026-01-05', ...more });
  const at = (date: Parameters<typeof repeats>[0]['date'], nextDate: string | null = null) =>
    repeats({ date, nextDate }, TODAY);

  it('has the frequency YNAB4 has, from its next day', () => {
    expect(at('2027-01-09')).toEqual({ frequency: 'never', date: '2027-01-09' });
    expect(at({ frequency: 'weekly', interval: 2, start: '2026-12-04' })).toEqual({
      frequency: 'everyOtherWeek',
      date: '2027-01-01',
    });
    expect(at({ frequency: 'daily', interval: 14, start: '2026-12-04' })).toEqual({
      frequency: 'everyOtherWeek',
      date: '2027-01-01',
    });
    expect(at(monthly())).toEqual({ frequency: 'monthly', date: '2027-01-05' });
    // Paid early: Actual's next day is a month on.
    expect(at(monthly(), '2027-02-05')).toEqual({ frequency: 'monthly', date: '2027-02-05' });
    expect(at(monthly({ interval: 6 }))).toEqual({ frequency: 'twiceAYear', date: '2027-01-05' });
    expect(at({ frequency: 'yearly', start: '2024-03-01' })).toEqual({ frequency: 'yearly', date: '2027-03-01' });
    expect(
      at(
        monthly({
          patterns: [
            { type: 'day', value: 16 },
            { type: 'day', value: 1 },
          ],
        }),
      ),
    ).toEqual({ frequency: 'twiceAMonth', date: '2027-01-01' });
  });

  it('starts on a day Actual has, passing over months without it, and says YNAB4 doesn’t', () => {
    const later = (date: Parameters<typeof repeats>[0]['date']) => repeats({ date, nextDate: '2027-02-01' }, TODAY);
    expect(later(monthly({ start: '2026-12-31' }))).toMatchObject({
      date: '2027-03-31',
      but: expect.stringContaining('skips months'),
    });
    expect(later(monthly({ patterns: [{ type: 'day', value: -1 }] }))).toMatchObject({
      date: '2027-02-28',
      but: expect.stringContaining('earlier day'),
    });
    expect(
      later(
        monthly({
          patterns: [
            { type: 'day', value: 15 },
            { type: 'day', value: -1 },
          ],
        }),
      ),
    ).toMatchObject({ frequency: 'twiceAMonth', date: '2027-02-15' });
  });

  it('goes by its own day when Actual moved it off a weekend', () => {
    // 16 January 2027 is a Saturday, which Actual puts on Monday the 18th, or Friday the 15th.
    expect(
      at(monthly({ start: '2026-12-16', skipWeekend: true, weekendSolveMode: 'after' }), '2027-01-18'),
    ).toMatchObject({ frequency: 'monthly', date: '2027-01-16', but: expect.stringContaining('weekends') });
    expect(
      at(monthly({ start: '2026-12-16', skipWeekend: true, weekendSolveMode: 'before' }), '2027-01-15'),
    ).toMatchObject({ date: '2027-01-16' });
  });

  it('is left out, with why, when YNAB4 can’t repeat it so', () => {
    expect(at('2026-12-01')).toMatch(/past its date/);
    expect(at(monthly({ endMode: 'on_date' }))).toMatch(/ends/);
    expect(at(monthly({ interval: 5 }))).toMatch(/every 5 months/);
    expect(at(monthly({ patterns: [{ type: 'FR', value: 1 }] }))).toMatch(/weekday/);
    expect(
      at(
        monthly({
          patterns: [
            { type: 'day', value: 3 },
            { type: 'day', value: 20 },
          ],
        }),
      ),
    ).toMatch(/3, 20/);
    expect(at(null)).toMatch(/no date/);
  });
});
