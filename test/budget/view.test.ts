// What the screens show (src/engine/budget/view/view.ts): the synced budget with this phone's waiting changes applied
// by the same code that uploads them. The outside check is the sync itself: whatever is waiting, what the
// phone shows before it syncs is what the budget holds after it has.
import { runs } from '../support/runs';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { BudgetData } from '../../src/engine/budget/model';
import type { Change } from '../../src/engine/budget/changes';
import { activityOrder, olderRows, readBudget } from '../../src/engine/budget/view/view';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { record } from '../../src/engine/budget/changes/record';
import { UNCATEGORIZED } from '../../src/engine/core/schema';
import { type Entity, openFolder } from '../../src/engine/sync';
import { BUDGET, loadFixture } from '../support/fixture';
import { ORIGIN_MONTH } from '../support/origin';
import { add, desktopWrites, offlinePhone } from '../support/phone';
import { DINING, GROCERIES, RENT, sampleBudget } from '../support/sample-budget';

const month = (b: BudgetData, m: string) => b.months.find((x) => x.month === m)!;
const account = (b: BudgetData, id: string) => b.accounts.find((a) => a.id === id)!;
/** What desktop shows for the folder: everything synced, nothing waiting. */
const desktopShows = async (io = sampleBudget()) =>
  readBudget((await openFolder(io, BUDGET, { as: 'desktop' })).entities, undefined, {}, ORIGIN_MONTH);

describe('the synced budget', () => {
  it('lists accounts with their balances, categories with Income first, and payees', async () => {
    const b = (await offlinePhone()).budget.view();
    expect(b.accounts.map((a) => [a.id, a.name, a.onBudget, a.type, a.cleared, a.uncleared])).toEqual([
      ['3192A8BB-0172-7830-F16F-9A65B6B6911B', 'Test Account', true, 'Cash', 0, 0],
      ['CHK', 'Checking', true, 'Checking', 0, 605],
      ['VISA', 'Visa', true, 'CreditCard', 0, -120],
      ['HOUSE', 'House', false, 'OtherAsset', 0, -9999],
    ]);
    expect(b.categories.slice(0, 2).map((c) => [c.group, c.income])).toEqual([
      ['Income', true],
      ['Income', true],
    ]);
    expect(b.categories).toContainEqual({
      id: GROCERIES,
      name: 'Groceries',
      group: 'Everyday Expenses',
      income: false,
    });
    expect(b.payees).toEqual([]);
    expect(b.currency).toMatchObject({ locale: 'en_US', iso: null, digits: 2, dateLocale: 'en_US', code: 'USD' });
    expect(b.waiting).toBe(0);
  });

  it('orders payees as desktop does (Payee.compareTo: case-insensitive), the same on a phone set to another language', async () => {
    const synced = new Map((await openFolder(sampleBudget(), BUDGET, { as: 'desktop' })).entities);
    for (const [i, name] of ['Zinc', 'Äpple', 'apple', 'Apricot', 'Item 10', 'Item 9'].entries()) {
      synced.set(`P${i}`, { entityId: `P${i}`, entityType: 'payee', entityVersion: 'A-1', name, enabled: true });
    }
    // A phone set to Swedish sorts Ä after Z; desktop's order must not depend on that.
    const swedish = new Intl.Collator('sv');
    const spy = vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) {
      return swedish.compare(String(this), other);
    });
    try {
      expect(readBudget(synced, undefined, {}, ORIGIN_MONTH).payees.map((p) => p.name)).toEqual([
        'apple',
        'Äpple',
        'Apricot',
        'Item 10',
        'Item 9',
        'Zinc',
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("works out each month with desktop's rules", async () => {
    const b = await desktopShows();
    expect(month(b, '2026-09')).toMatchObject({
      notBudgetedLastMonth: 200,
      overspentLastMonth: 50,
      budgeted: 100,
      availableToBudget: 50,
    });
    expect(month(b, '2026-09').categories[RENT]).toEqual([0, -30, -30, 'carry']);
    expect(month(b, '2026-10').categories[DINING]).toEqual([0, -5, -5, 'cash']);
  });

  it('totals each month outflows and remaining as desktop totals them', async () => {
    const b = await desktopShows();
    // September: Groceries [100, -120, -20], Rent [0, -30, -30], Dining [0, 0, 0].
    expect(month(b, '2026-09')).toMatchObject({ outflows: -150, remaining: -50 });
    // October: Groceries [50, -10, 40], Rent [0, 0, -30] (confined overspending carried in), Dining [0, -5, -5].
    expect(month(b, '2026-10')).toMatchObject({ outflows: -15, remaining: 5 });
    // The bottom row stays desktop's totals even when the categories that feed it are split across groups.
    const outflow = b.categories.filter((c) => !c.income).map((c) => c.id);
    for (const m of b.months) {
      const outflows = outflow.reduce((sum, id) => sum + (m.categories[id]?.[1] ?? 0), 0);
      const remaining = outflow.reduce((sum, id) => sum + (m.categories[id]?.[2] ?? 0), 0);
      expect(m.outflows).toBeCloseTo(outflows, 9);
      expect(m.remaining).toBeCloseTo(remaining, 9);
    }
  });

  it('exposes the Uncategorized row and totals it like desktop', () => {
    const entities = new Map<string, Entity>(
      [
        { entityId: 'a1', entityType: 'account', accountType: 'Checking', accountName: 'Checking', onBudget: true },
        { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
        {
          entityId: 't1',
          entityType: 'transaction',
          accountId: 'a1',
          date: '2026-10-01',
          amount: -25,
          categoryId: null,
        },
      ].map((e) => [e.entityId, { entityVersion: 'A-1', ...e } as Entity]),
    );
    const m = readBudget(entities, undefined, {}, ORIGIN_MONTH).months.find((x) => x.month === '2026-10')!;
    expect(m.categories[UNCATEGORIZED]).toEqual([0, -25, -25, 'cash']);
    expect(m.outflows).toBe(-25);
    expect(m.remaining).toBe(-25);
  });

  // Activity's head ("N transactions to review", YNAB's "N New transactions") lists every transaction waiting for
  // review, however old, cleared or not: an import (accepted false) and a scheduled one, not one entered by hand.
  it('lists the transactions waiting for review, cleared ones too, beside the uncleared', () => {
    const entities = new Map<string, Entity>(
      [
        { entityId: 'a1', entityType: 'account', accountType: 'Checking', accountName: 'Checking', onBudget: true },
        { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
        {
          entityId: 'imp',
          entityType: 'transaction',
          accountId: 'a1',
          date: '2026-10-02',
          amount: -5,
          categoryId: null,
          accepted: false,
          source: 'Imported',
          cleared: 'Cleared',
        },
        {
          entityId: 'S1_2026-10-03_1',
          entityType: 'transaction',
          accountId: 'a1',
          date: '2026-10-03',
          amount: -7,
          categoryId: null,
          accepted: false,
          dateEnteredFromSchedule: '2026-10-03',
          cleared: 'Uncleared',
        },
        {
          entityId: 'own',
          entityType: 'transaction',
          accountId: 'a1',
          date: '2026-10-01',
          amount: -9,
          categoryId: null,
          accepted: true,
          cleared: 'Uncleared',
        },
      ].map((e) => [e.entityId, { entityVersion: 'A-1', ...e } as Entity]),
    );
    const b = readBudget(entities, undefined, {}, ORIGIN_MONTH);
    expect(b.review.map((t) => [t.id, t.review])).toEqual([
      ['S1_2026-10-03_1', 'scheduled'],
      ['imp', 'imported'],
    ]);
    expect(b.uncleared.map((t) => t.id)).toEqual(['S1_2026-10-03_1', 'own']);
  });

  it('exposes hidden categories under their own group, names unmangled', () => {
    const entities = new Map<string, Entity>(
      [
        {
          entityId: 'MasterCategory/__Hidden__',
          entityType: 'masterCategory',
          name: 'Hidden Categories',
          type: 'OUTFLOW',
        },
        { entityId: 'm1', entityType: 'masterCategory', name: 'Everyday Expenses', type: 'OUTFLOW' },
        { entityId: 'a1', entityType: 'account', accountType: 'Checking', accountName: 'Checking', onBudget: true },
        { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
        { entityId: 'c1', entityType: 'category', name: 'Groceries', masterCategoryId: 'm1' },
        {
          entityId: 'hc1',
          entityType: 'category',
          name: 'Everyday Expenses ` Groceries ` m1',
          masterCategoryId: 'MasterCategory/__Hidden__',
        },
        {
          entityId: 't1',
          entityType: 'transaction',
          accountId: 'a1',
          date: '2026-10-01',
          amount: -10,
          categoryId: 'hc1',
        },
      ].map((e) => [e.entityId, { entityVersion: 'A-1', ...e } as Entity]),
    );
    const b = readBudget(entities, undefined, {}, ORIGIN_MONTH);
    expect(b.hiddenCategories).toEqual([
      { id: 'hc1', name: 'Everyday Expenses: Groceries', group: 'Hidden Categories', income: false },
    ]);
    expect(b.categories.some((c) => c.id === 'hc1')).toBe(false);
    const m = b.months.find((x) => x.month === '2026-10')!;
    expect(m.categories.hc1).toEqual([0, -10, -10, 'cash']);
    // Hidden categories stay in the month totals, as desktop totals them.
    expect(m.outflows).toBe(-10);
    expect(m.remaining).toBe(-10);
  });

  it('gives every category a row in every month, nothing budgeted, spent or left included', async () => {
    const b = await desktopShows();
    const outflow = b.categories.filter((c) => !c.income).map((c) => c.id);
    for (const m of b.months) for (const id of outflow) expect(m.categories[id], `${m.month} ${id}`).toBeDefined();
    expect(month(b, '2026-08').categories[DINING]).toEqual([0, 0, 0]);
  });

  it("lists an account's transactions newest first, as desktop labels them", async () => {
    const chk = account(await desktopShows(), 'CHK');
    expect(chk.transactions.map((t) => t.id)).toEqual(['T8', 'T6', 'T5', 'T3', 'T2', 'T1']);
    expect(chk.transactions[0]).toMatchObject({
      category: 'Split (2)',
      split: true,
      amount: -15,
      cleared: false,
      state: 'synced',
      accountName: 'Checking',
    });
    expect(chk.transactions[1]).toMatchObject({ category: 'Income for October', amount: 500 });
    expect(chk.more).toBe(false);
  });
});

describe('waiting changes show at once', () => {
  it('a budgeted amount: in its category and Available to Budget, and in every month after', async () => {
    const phone = await offlinePhone();
    const before = phone.budget.view();
    const b = phone.change({ budget: 80, month: '2026-10', categoryId: GROCERIES });
    expect(month(b, '2026-10').categories[GROCERIES]).toEqual([80, -10, 70]);
    expect(month(b, '2026-10').availableToBudget).toBe(month(before, '2026-10').availableToBudget - 30);
    // November starts from what October left, so it moves too, as it will on desktop.
    expect(month(b, '2026-11').availableToBudget).toBe(month(before, '2026-11').availableToBudget - 30);
    expect(month(b, '2026-10').waiting).toEqual([GROCERIES]);
    expect(b.waiting).toBe(1);
  });

  it('a new transaction: in its account as waiting, in its category, and in the list of what is unsent', async () => {
    const b = (await offlinePhone()).change(
      add({ amount: -25, categoryId: GROCERIES, payee: { id: null, name: 'Corner Shop' }, memo: 'milk' }),
    );
    const chk = account(b, 'CHK');
    expect(chk.uncleared).toBe(580);
    const id = b.unsent[0].id;
    expect(chk.transactions[0]).toMatchObject({
      id,
      payee: 'Corner Shop',
      category: 'Groceries',
      memo: 'milk',
      amount: -25,
      state: 'waiting',
    });
    expect(month(b, '2026-10').categories[GROCERIES]).toEqual([50, -35, 15]);
    expect(b.unsent.map((r) => [r.id, r.payee, r.accountName])).toEqual([[id, 'Corner Shop', 'Checking']]);
    expect(b.activity.some((r) => r.id === id)).toBe(false);
    expect(b.payees.map((p) => p.name)).toEqual(['Corner Shop']);
  });

  it('a transfer: waiting in both accounts, once in what is unsent', async () => {
    const b = (await offlinePhone()).change(add({ transferAccountId: 'VISA', amount: -100 }));
    expect(b.unsent).toHaveLength(1);
    expect(account(b, 'CHK').transactions[0]).toMatchObject({
      id: b.unsent[0].id,
      payee: 'Transfer : Visa',
      category: 'Transfer',
      state: 'waiting',
      transferAccountId: 'VISA',
    });
    expect(account(b, 'VISA').transactions[0]).toMatchObject({
      payee: 'Transfer : Checking',
      amount: 100,
      state: 'waiting',
    });
  });

  it('an edit: the new values, marked as changed, on both sides of a transfer', async () => {
    const phone = await offlinePhone();
    phone.change(add({ transferAccountId: 'VISA', date: '2026-10-10', amount: -100 }));
    const id = (await phone.online()).accounts
      .find((a) => a.id === 'CHK')!
      .transactions.find((t) => t.amount === -100)!.id;
    phone.origin.online = false;
    const b = phone.change({ edit: id, set: { amount: -80, memo: 'card' } }, { edit: 'T2', set: { cleared: true } });
    expect(account(b, 'CHK').transactions.find((t) => t.id === id)).toMatchObject({
      amount: -80,
      memo: 'card',
      state: 'edited',
    });
    expect(account(b, 'VISA').transactions.find((t) => t.transferAccountId === 'CHK')).toMatchObject({
      amount: 80,
      memo: 'card',
      state: 'edited',
    });
    expect(b.activity.find((t) => t.id === 'T2')).toMatchObject({ cleared: true, state: 'edited' });
    expect(account(b, 'CHK').cleared).toBe(-350);
  });

  it('a delete: gone from the account and its balance', async () => {
    const b = (await offlinePhone()).change({ remove: 'T2' });
    expect(account(b, 'CHK').transactions.some((t) => t.id === 'T2')).toBe(false);
    expect(account(b, 'CHK').uncleared).toBe(955);
  });

  it('notes on a month and on a category in it', async () => {
    const b = (await offlinePhone()).change(
      { note: 'Diwali month', month: '2026-10', categoryId: null },
      { note: 'sweets', month: '2026-10', categoryId: GROCERIES },
    );
    expect(month(b, '2026-10')).toMatchObject({ note: 'Diwali month', notes: { [GROCERIES]: 'sweets' } });
    const removed = (await offlinePhone()).change(
      { note: 'Diwali month', month: '2026-10', categoryId: null },
      { note: '', month: '2026-10', categoryId: null },
    );
    expect(month(removed, '2026-10').note).toBe('');
  });

  it('a change that can no longer be written shows as waiting, and nothing else breaks', async () => {
    const phone = await offlinePhone();
    phone.change(add({ transferAccountId: 'VISA', amount: -5 }));
    // Desktop deletes the card account before the transfer goes up.
    desktopWrites(phone.io, [{ entityType: 'account', entityId: 'VISA', accountName: 'Visa', isTombstone: true }]);
    const b = await phone.online();
    expect(b.unsent).toMatchObject([
      { payee: 'Transfer : Visa', accountName: 'Checking', amount: -5, state: 'waiting' },
    ]);
    expect(account(b, 'CHK').uncleared).toBe(605);
  });
});

describe('the account a new transaction starts in', () => {
  it('is the default if set and still there, else the last used, else the first', async () => {
    expect(
      (await offlinePhone(sampleBudget(), { defaultAccounts: { [BUDGET]: 'VISA' } })).change(add({ accountId: 'CHK' }))
        .newTransactionAccount,
    ).toBe('VISA');
    expect(
      (await offlinePhone(sampleBudget(), { defaultAccounts: { [BUDGET]: 'GONE' } })).change(add({ accountId: 'CHK' }))
        .newTransactionAccount,
    ).toBe('CHK');
    expect((await offlinePhone(sampleBudget())).budget.view().newTransactionAccount).toBe(
      '3192A8BB-0172-7830-F16F-9A65B6B6911B',
    );
  });
});

describe('all accounts in one list', () => {
  // A small budget of its own: two accounts, four transactions on two days.
  const entities = new Map<string, Entity>(
    [
      { entityId: 'a1', entityType: 'account', accountType: 'Checking', accountName: 'Checking', onBudget: true },
      { entityId: 'a2', entityType: 'account', accountType: 'Savings', accountName: 'Savings', onBudget: true },
      { entityId: 'm1', entityType: 'masterCategory', name: 'Everyday' },
      { entityId: 'c1', entityType: 'category', name: 'Groceries', masterCategoryId: 'm1' },
      { entityId: 'p1', entityType: 'payee', name: 'Corner Shop' },
      { entityId: 'p2', entityType: 'payee', name: 'Bakery' },
      ...(
        [
          ['t1', 'a1', '2026-10-15', -400, 'Cleared', 'p1'],
          ['t2', 'a1', '2026-10-16', -50, 'Uncleared', 'p2'],
          ['t3', 'a2', '2026-10-16', -50.5, 'Uncleared', 'p1'],
          ['t4', 'a2', '2026-10-16', 1000, 'Cleared', 'p1'],
        ] as const
      ).map(([id, acct, date, amount, cleared, payee]) => ({
        entityId: id,
        entityType: 'transaction',
        accountId: acct,
        date,
        amount,
        cleared,
        payeeId: payee,
        categoryId: 'c1',
        memo: id === 't2' ? 'Bread' : null,
      })),
    ].map((e) => [e.entityId, { entityVersion: 'A-1', ...e } as Entity]),
  );
  const activity = () => readBudget(entities, undefined, {}, ORIGIN_MONTH).activity;

  it('merges every account, newest day first, with desktop’s tie-break within a day', () => {
    expect(activity().map((r) => r.id)).toEqual(['t4', 't2', 't3', 't1']);
    expect(activity().find((r) => r.id === 't3')!.accountName).toBe('Savings');
  });

  it('shows waiting edits', async () => {
    const rows = (await offlinePhone()).change({ edit: 'T2', set: { cleared: true } }, { remove: 'T1' }).activity;
    expect(rows.find((r) => r.id === 'T2')).toMatchObject({ cleared: true, state: 'edited' });
    expect(rows.some((r) => r.id === 'T1')).toBe(false);
  });

  it('keeps older uncleared transactions beyond what each account shows', () => {
    const many = new Map(entities);
    for (let i = 0; i < 70; i++)
      many.set(`x${i}`, {
        entityId: `x${i}`,
        entityType: 'transaction',
        entityVersion: 'A-1',
        accountId: 'a1',
        date: '2026-11-01',
        amount: -1,
        cleared: 'Cleared',
        categoryId: 'c1',
      } as Entity);
    const b = readBudget(many, undefined, {}, ORIGIN_MONTH);
    expect(b.accounts.find((a) => a.id === 'a1')!.transactions).toHaveLength(60);
    expect(b.accounts.find((a) => a.id === 'a1')!.more).toBe(true);
    expect(b.uncleared.map((r) => r.id).sort()).toEqual(['t2', 't3']);
  });

  it('pages through the older rows the view does not list, for an account and for all accounts (more than 60 cleared)', () => {
    const many = new Map(entities);
    for (let i = 0; i < 70; i++) {
      const day = String(1 + (i % 28)).padStart(2, '0');
      many.set(`x${i}`, {
        entityId: `x${i}`,
        entityType: 'transaction',
        entityVersion: 'A-1',
        accountId: 'a1',
        date: `2026-0${1 + Math.floor(i / 28)}-${day}`,
        amount: -1 - i,
        cleared: 'Cleared',
        categoryId: 'c1',
      } as Entity);
    }
    const b = readBudget(many, undefined, {}, ORIGIN_MONTH);
    const a1 = b.accounts.find((a) => a.id === 'a1')!;
    const register = [...a1.transactions];
    let before: string | null = null;
    for (;;) {
      const page = olderRows(many, emptyLog(), 'a1', before, 7);
      register.push(...page.rows);
      before = page.rows.at(-1)?.id ?? null;
      if (!page.more) break;
    }
    const total = [...many.values()].filter((e) => e.entityType === 'transaction' && e.accountId === 'a1').length;
    expect(new Set(register.map((t) => t.id)).size).toBe(total);
    expect(register.map((t) => t.date)).toEqual([...register.map((t) => t.date)].sort().reverse());

    // All accounts: the pages carry on from Activity's rows, and together they are the whole register in order.
    const first = olderRows(many, emptyLog(), 'all', null, 1000);
    expect(first.more).toBe(false);
    const merged = [...b.activity, ...first.rows];
    expect(merged).toEqual([...merged].sort(activityOrder));
    expect(new Set(merged.map((t) => t.id)).size).toBe(merged.length);
    expect(merged).toHaveLength([...many.values()].filter((e) => e.entityType === 'transaction').length);
    // A row no longer in the register starts again at the first page.
    expect(olderRows(many, emptyLog(), 'a1', 'gone', 3).rows).toEqual(olderRows(many, emptyLog(), 'a1', null, 3).rows);
  });
});

// Activity's list is desktop's all-accounts register from its newest row, in whole days: what a busy account did last
// week is there before what a quiet one did years ago, and an old uncleared row waits for its turn.
describe('the all-accounts register, a page at a time', () => {
  const day = (i: number) =>
    new Date(Date.UTC(2026, 9, 28) - Math.floor(i / 5) * 86_400_000).toISOString().slice(0, 10);
  const register = new Map<string, Entity>([
    ...(['busy', 'quiet'] as const).map(
      (id, i) =>
        [
          id,
          {
            entityId: id,
            entityType: 'account',
            entityVersion: 'A-1',
            accountName: id,
            accountType: 'Checking',
            onBudget: true,
            sortableIndex: i,
          },
        ] as [string, Entity],
    ),
    // The busy account: five a day for 60 days. The quiet one: one row a year for 70 years, the oldest left uncleared.
    ...Array.from(
      { length: 300 },
      (_, i) =>
        [
          `b${i}`,
          {
            entityId: `b${i}`,
            entityType: 'transaction',
            entityVersion: 'A-1',
            accountId: 'busy',
            date: day(i),
            amount: -1 - i,
            cleared: 'Cleared',
            categoryId: 'c1',
          },
        ] as [string, Entity],
    ),
    ...Array.from(
      { length: 70 },
      (_, i) =>
        [
          `q${i}`,
          {
            entityId: `q${i}`,
            entityType: 'transaction',
            entityVersion: 'A-1',
            accountId: 'quiet',
            date: `${2025 - i}-06-01`,
            amount: -5,
            cleared: i === 69 ? 'Uncleared' : 'Reconciled',
            categoryId: 'c1',
          },
        ] as [string, Entity],
    ),
  ]);
  const everything = () => [
    ...readBudget(register, emptyLog(), {}, ORIGIN_MONTH).activity,
    ...olderRows(register, emptyLog(), 'all', null, 10_000).rows,
  ];

  it('starts with the newest whole days of every account, and no older row', () => {
    const b = readBudget(register, emptyLog(), {}, ORIGIN_MONTH);
    expect(b.activity.map((t) => t.id)).toEqual(
      everything()
        .slice(0, b.activity.length)
        .map((t) => t.id),
    );
    expect(b.activity.length).toBeGreaterThanOrEqual(40);
    expect(b.activity.length % 5).toBe(0);
    expect(b.activity.every((t) => t.accountId === 'busy')).toBe(true);
    expect(b.activityMore).toBe(true);
    // The old uncleared row is not on the first screen, but "uncleared" still has it.
    expect(b.uncleared.map((t) => t.id)).toEqual(['q69']);
  });

  it('pages on in whole days, with no row skipped or twice, to the end', () => {
    const b = readBudget(register, emptyLog(), {}, ORIGIN_MONTH);
    const rows = [...b.activity];
    let before: string | null = null;
    for (;;) {
      const page = olderRows(register, emptyLog(), 'all', before, 3);
      // A page ends where a day does.
      expect(page.rows.length).toBeGreaterThanOrEqual(1);
      if (page.more)
        expect(olderRows(register, emptyLog(), 'all', page.rows.at(-1)!.id, 1).rows[0].date).not.toBe(
          page.rows.at(-1)!.date,
        );
      rows.push(...page.rows);
      before = page.rows.at(-1)!.id;
      if (!page.more) break;
    }
    expect(rows.map((t) => t.id)).toEqual(everything().map((t) => t.id));
    expect(rows).toEqual([...rows].sort(activityOrder));
    expect(rows).toHaveLength(370);
  });

  it('reads the budget again once a change waits or a sync brings another', () => {
    const before = readBudget(register, emptyLog(), {}, ORIGIN_MONTH).activity[0];
    const synced = new Map(register).set('b0', { ...register.get('b0')!, memo: 'from desktop' });
    expect(readBudget(synced, emptyLog(), {}, ORIGIN_MONTH).activity[0]).toMatchObject({
      id: before.id,
      memo: 'from desktop',
    });
  });
});

// The view keeps the rows it made and the order it put them in from one read to the next. Whatever came between,
// a read must show what a read with nothing kept shows: a fresh copy of the module keeps nothing.
describe('what a read keeps for the next', () => {
  const fresh = async () => {
    vi.resetModules();
    return (await import('../../src/engine/budget/view/view')).readBudget;
  };
  const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
  type Step = { synced: (m: Map<string, Entity>, i: number) => void } | { change: Change };
  const ofType = (m: Map<string, Entity>, type: string) =>
    [...m.values()].filter((e) => e.entityType === type && !e.isTombstone);
  const touch = (type: string, set: (e: Entity, i: number) => Partial<Entity>): Step => ({
    synced: (m, i) => {
      const list = ofType(m, type);
      const e = list[i % list.length];
      if (e) m.set(e.entityId, { ...e, ...set(e, i) });
    },
  });
  const step: fc.Arbitrary<Step> = fc.oneof(
    fc.constant(touch('payee', (_, i) => ({ name: `Renamed ${i}` }))),
    fc.constant(touch('category', (_, i) => ({ name: `Renamed ${i}` }))),
    fc.constant(touch('account', (_, i) => ({ accountName: `Renamed ${i}` }))),
    fc.constant(touch('transaction', (_, i) => ({ memo: `from desktop ${i}`, amount: -i }))),
    fc.constant(touch('transaction', () => ({ isTombstone: true }))),
    fc.constant<Step>({
      synced: (m, i) => {
        const t = ofType(m, 'transaction')[0];
        if (t) m.set(`NEW-${i}`, { ...t, entityId: `NEW-${i}`, date: '2026-10-10', amount: -7 });
      },
    }),
    fc
      .record({
        edit: fc.constantFrom('T2', 'T3', 'T4', 'T5', 'T6'),
        set: fc.record(
          { amount: fc.constantFrom(-1, -350), memo: fc.constantFrom('', 'changed'), cleared: fc.boolean() },
          { requiredKeys: [] },
        ),
      })
      .map((change): Step => ({ change })),
    fc.constant<Step>({ change: add({ date: '2026-10-21', amount: -3 }) }),
  );

  it('shows after any run of syncs and changes what a read with nothing kept shows', async () => {
    const start = (await openFolder(sampleBudget(), BUDGET, { as: 'phone' })).entities;
    let n = 0;
    const ids = { entityId: () => `ID-${n++}`, actId: () => `ACT-${n++}`, now: () => 1_800_000_000_000 + n };
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 8 }), async (steps) => {
        let synced = new Map(start);
        let log = emptyLog();
        readBudget(synced, log, {}, ORIGIN_MONTH);
        for (const [i, s] of steps.entries()) {
          if ('synced' in s) {
            synced = new Map(synced);
            s.synced(synced, i);
          } else log = record(log, s.change, synced, ids).log;
          const kept = readBudget(synced, log, {}, ORIGIN_MONTH);
          // As plain data: the currency's functions come from each copy of the module.
          expect(plain(kept)).toEqual(plain((await fresh())(synced, log, {}, ORIGIN_MONTH)));
          expect(olderRows(synced, log, 'all', null, 10_000)).toEqual(
            (await import('../../src/engine/budget/view/view')).olderRows(synced, log, 'all', null, 10_000),
          );
        }
      }),
      { numRuns: runs(100) },
    );
  }, 60_000);
});

// The outside check: sync the waiting changes and read the budget again. Nothing on screen may change
// but the marks that say a change is waiting.
describe('before and after the sync', () => {
  const accountId = fc.constantFrom('CHK', 'VISA', 'HOUSE');
  const amount = fc.integer({ min: -50000, max: 50000 }).map((x) => x / 100);
  const date = fc.constantFrom('2026-08-15', '2026-09-30', '2026-10-01', '2026-11-20', '2026-12-05');
  const category = fc.constantFrom(null, GROCERIES, RENT, DINING, 'Category/__ImmediateIncome__');
  const transaction = fc
    .record({
      accountId,
      transfer: fc.option(accountId),
      date,
      amount,
      categoryId: category,
      payee: fc.constantFrom(null, 'Corner Shop', 'Grocer'),
      cleared: fc.boolean(),
    })
    .map((t) =>
      add({
        accountId: t.accountId,
        transferAccountId: t.transfer,
        date: t.date,
        amount: t.amount,
        categoryId: t.categoryId,
        payee: t.payee ? { id: null, name: t.payee } : null,
        cleared: t.cleared,
      }),
    );
  const budget: fc.Arbitrary<Change> = fc.record({
    month: fc.constantFrom('2026-09', '2026-10', '2026-11', '2026-12'),
    categoryId: fc.constantFrom(GROCERIES, RENT, DINING),
    budget: fc.integer({ min: 0, max: 100000 }).map((x) => x / 100),
  });
  const edit: fc.Arbitrary<Change> = fc.oneof(
    fc.record({
      edit: fc.constantFrom('T2', 'T3', 'T4', 'T5', 'T6'),
      set: fc.record(
        { amount, memo: fc.constantFrom('', 'changed'), cleared: fc.boolean(), categoryId: category },
        { requiredKeys: [] },
      ),
    }),
    fc.record({ remove: fc.constantFrom('T2', 'T5') }),
  );
  const note: fc.Arbitrary<Change> = fc.record({
    month: fc.constantFrom('2026-10', '2026-11'),
    categoryId: fc.constantFrom(null, GROCERIES),
    note: fc.constantFrom('', 'a note'),
  });
  const changes = fc.array(fc.oneof(transaction, budget, edit, note), { maxLength: 12 });
  /** What the screens show, without the marks for changes still waiting. */
  const shown = (b: BudgetData) => ({
    months: b.months.map(({ waiting: _w, ...m }) => m),
    accounts: b.accounts.map((a) => ({ ...a, transactions: a.transactions.map(({ state: _s, ...t }) => t) })),
    activity: b.activity.map(({ state: _s, ...t }) => t),
    payees: b.payees,
    categories: b.categories,
  });

  /** Syncs what waits; `fresh` reads the budget back from the folder, as the next device to open it loads it. */
  async function check(
    list: Change[],
    { fresh, nested, fullFiles }: { fresh: boolean; nested: boolean; fullFiles?: boolean },
  ) {
    const phone = await offlinePhone(sampleBudget({ nested }), {}, fullFiles);
    const before = phone.change(...list);
    const after = await phone.online();
    const synced = fresh ? await desktopShows(phone.io) : after;
    // The unsent transactions are in the accounts after the sync; the activity list only has synced ones.
    const { activity: a1, ...rest1 } = shown(before);
    const { activity: a2, ...rest2 } = shown(synced);
    expect(rest1).toEqual(rest2);
    const sentIds = new Set(before.unsent.map((t) => t.id));
    expect(a1).toEqual(
      a2.filter((t) => !sentIds.has(t.id) && !(t.transferAccountId && [...sentIds].some((id) => t.id === `${id}_T_0`))),
    );
  }

  it('what the phone shows while changes wait is what the budget holds once they are synced', async () => {
    await fc.assert(
      fc.asyncProperty(changes, (list) => check(list, { fresh: false, nested: true })),
      { numRuns: runs(600) },
    );
  }, 600_000);

  it('and what the next device to open the budget loads from the folder', async () => {
    await fc.assert(
      fc.asyncProperty(changes, (list) => check(list, { fresh: true, nested: false })),
      { numRuns: runs(600) },
    );
  }, 600_000);

  // Known hazard, from before this code: a month whose rows came inside it (as old
  // Dollar Duty wrote them), then changed again in a later diff, loses those rows when both diffs are loaded
  // together. Recorded here so a fix shows up; the phone itself never writes rows inside a month. Without this phone's
  // own full file, which holds the month whole, so the next device loads the diffs.
  it.fails('a month whose rows came inside it keeps them when a later diff changes the month', async () => {
    await check([{ note: 'x', month: '2026-11', categoryId: null }], { fresh: true, nested: true, fullFiles: false });
  });
});

describe('the sample budget alone', () => {
  it('has no months to show when nothing was ever budgeted', async () => {
    const b = (await offlinePhone(loadFixture())).budget.view();
    expect(b.accounts).toHaveLength(1);
    expect(b.newTransactionAccount).toBe('3192A8BB-0172-7830-F16F-9A65B6B6911B');
  });
});
