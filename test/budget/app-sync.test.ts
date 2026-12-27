// The app's sync on the verified core: registering, publishing the phone's changes, and what the
// screens show. Runs against the sample budget in test/fixtures, in memory.
import { afterAll, describe, expect, it } from 'vitest';
import type { BudgetData, Draft } from '../../src/engine/budget/model';
import type { Change } from '../../src/engine/budget/changes';
import { thisMonth } from '../support/clock';
import { readBudget } from '../../src/engine/budget/view/view';
import { createBudget } from '../support/one-budget';
import { type MemoryIO, openFolder } from '../../src/engine/sync';
import { Origin } from '../support/origin';
import { BUDGET, DATA, loadFixture } from '../support/fixture';
import { DINING, GROCERIES, RENT, sampleBudget } from '../support/sample-budget';
import { assertOnlyOwnFilesChanged, ValidatingIO } from '../harness/validator';
import { fixtureShapes } from '../support/validator-fixture';

const PHONE = { deviceGUID: null, friendlyName: 'My iPhone' };

const ACCOUNT = '3192A8BB-0172-7830-F16F-9A65B6B6911B';
/** A new transaction as the entry sheet makes it. */
const add = (d: Partial<Draft>): Change => ({
  add: {
    accountId: 'CHK',
    transferAccountId: null,
    date: '2026-10-15',
    amount: -1,
    payee: null,
    categoryId: null,
    memo: '',
    cleared: false,
    flag: null,
    ...d,
  },
});
const named = (name: string) => ({ id: null, name });

/** Each phone's storage, by its device GUID, so a later sync as that GUID is the same phone. */
const phones = new Map<string, Map<string, string>>();

/**
 * The app on a phone (a new one, or the one with this device GUID): it opens the budget, which registers it the
 * first time, then makes the changes as the screens do and syncs them. Returns the phone's device, the diff it
 * published (if any) and what desktop then loads, as the screens show it.
 */
async function syncAs(io: MemoryIO, changes: Change[] = [], deviceGUID: string | null = null) {
  // Every write goes through the protocol validator: only this phone's own files, and only fields desktop writes.
  const guarded = new ValidatingIO(io, {
    shapes: await fixtureShapes(),
    own: deviceGUID ? { deviceGUID } : undefined,
    unverified: 'collect',
  });
  const before = io.snapshot();
  const origin = new Origin(guarded);
  origin.choices.set({ deviceName: PHONE.friendlyName });
  for (const [k, v] of (deviceGUID && phones.get(deviceGUID)) || []) origin.data.set(k, v);
  const budget = createBudget(origin.tab());
  const sync = async () => {
    await budget.sync();
    if (budget.view().status.kind === 'error') throw new Error(JSON.stringify(budget.view().status.problem));
  };
  budget.open(BUDGET);
  await sync();
  const letter = budget.view().device;
  const row = (await openFolder(io, BUDGET, { as: 'phone' })).devices.find((d) => d.letter === letter)!;
  const device = { deviceGUID: row.guid, shortDeviceId: row.letter, friendlyName: row.name };
  phones.set(device.deviceGUID, origin.data);
  const mine = () =>
    [...io.files.keys()].filter((k) => k.startsWith(`${DATA}/${device.deviceGUID}/`) && k.endsWith('.ydiff'));
  const had = mine();
  for (const c of changes) budget.change(c);
  if (changes.length) await sync();
  assertOnlyOwnFilesChanged(before, io.snapshot(), device);
  for (const key of guarded.unverifiedKeys()) unverified.add(key);
  const published =
    mine()
      .find((k) => !had.includes(k))
      ?.split('/')
      .pop() ?? null;
  const diff = published ? JSON.parse(await io.read(`${DATA}/${device.deviceGUID}/${published}`)) : null;
  const lists = readBudget((await openFolder(io, BUDGET, { as: 'phone' })).entities, undefined, undefined, thisMonth());
  return { device, published, lists, diff, items: (diff?.items ?? []) as Record<string, unknown>[] };
}
const month = (lists: BudgetData, m: string) => lists.months.find((x) => x.month === m)!;
const register = (lists: BudgetData, id: string) => lists.accounts.find((a) => a.id === id)!;

/**
 * What the protocol validator cannot judge from the in-repo fixture (a single desktop device, which
 * never wrote a monthlyCategoryBudget and whose Budget.yfull omits falsy fields). Each entry is a gap
 * in the oracle, not an approval: once the oracle writes the field,
 * the entry has to go.
 */
const UNVERIFIED_IN_FIXTURE = ['monthlyBudget.note', 'monthlyCategoryBudget'];
const unverified = new Set<string>();

afterAll(() => {
  const unexpected = [...unverified].filter((k) => !UNVERIFIED_IN_FIXTURE.includes(k));
  expect(
    unexpected,
    'the validator found fields or entity types its oracle cannot judge; see UNVERIFIED_IN_FIXTURE',
  ).toEqual([]);
});

describe('registering and publishing', () => {
  it('reads accounts, categories and payees', async () => {
    const { lists } = await syncAs(loadFixture());
    expect(lists.accounts).toMatchObject([
      { id: '3192A8BB-0172-7830-F16F-9A65B6B6911B', name: 'Test Account', onBudget: true },
    ]);
    expect(lists.accounts).toHaveLength(1);
    expect(lists.categories).toContainEqual({
      id: 'A16',
      name: 'Groceries',
      group: 'Everyday Expenses',
      income: false,
    });
    expect(lists.categories[0].group).toBe('Income');
    // Transfer payees and the disabled "Starting Balance" payee are not offered.
    expect(lists.payees).toEqual([]);
    expect(lists.currency.locale).toBe('en_US');
  });

  it("registers this phone as a new device once, leaving the desktop's file alone", async () => {
    const io = loadFixture();
    const first = await syncAs(io);
    expect(first.device.shortDeviceId).toBe('0');
    expect(first.published).toBeNull();
    const device = JSON.parse(await io.read(`${DATA}/devices/0.ydevice`));
    expect(device).toMatchObject({
      deviceGUID: first.device.deviceGUID,
      hasFullKnowledge: false,
      friendlyName: 'My iPhone',
      knowledgeInFullBudgetFile: null,
      knowledge: 'A-67',
    });
    expect(JSON.parse(await io.read(`${DATA}/devices/A.ydevice`)).knowledge).toBe('A-67');

    const again = await syncAs(io, [], first.device.deviceGUID);
    expect(again.device).toEqual(first.device);
  });

  it('publishes transactions as a diff the desktop can pick up', async () => {
    const io = loadFixture();
    const { device } = await syncAs(io);
    const account = '3192A8BB-0172-7830-F16F-9A65B6B6911B';
    const { published, diff, items, lists } = await syncAs(
      io,
      [
        add({
          accountId: account,
          amount: -12.345,
          payee: named('Corner Cafe'),
          categoryId: 'A19',
          memo: ' coffee ',
          flag: 'Purple',
        }),
        add({ accountId: account, amount: -3, payee: named('corner cafe'), categoryId: 'A19' }),
      ],
      device.deviceGUID,
    );
    expect(published).toBe('0-0,A-67_0-5.ydiff');
    expect(diff).toMatchObject({
      shortDeviceId: '0',
      startVersion: '0-0,A-67',
      endVersion: '0-5,A-67',
      dataVersion: '4.2',
    });
    const [payee, t1, t2] = items;
    // The payee learns each transaction entered with it, as desktop's does (updateAutoFillSettings): the last one's memo and amount.
    expect(payee).toMatchObject({
      entityType: 'payee',
      name: 'Corner Cafe',
      entityVersion: '0-5',
      enabled: true,
      autoFillCategoryId: 'A19',
      autoFillMemo: null,
      autoFillAmount: -3,
      isTombstone: false,
    });
    expect(t1).toMatchObject({
      entityType: 'transaction',
      entityVersion: '0-2',
      amount: -12.35,
      payeeId: payee.entityId,
      categoryId: 'A19',
      memo: 'coffee',
      cleared: 'Uncleared',
      accepted: true,
      date: '2026-10-15',
      flag: 'Purple',
    });
    // The second transaction reuses the payee created in the same batch.
    expect(t2).toMatchObject({ entityVersion: '0-4', payeeId: payee.entityId, memo: null, flag: null });
    expect(items).toHaveLength(3);
    expect(JSON.parse(await io.read(`${DATA}/devices/0.ydevice`)).knowledge).toBe('0-5,A-67');
    // The phone's own changes show at once, before the desktop has merged them.
    expect(lists.payees.map((p) => p.name)).toEqual(['Corner Cafe']);
  });

  it('builds on what the desktop published since, and keeps a field it changed', async () => {
    const io = loadFixture();
    const { device } = await syncAs(io);
    const first = await syncAs(
      io,
      [add({ accountId: ACCOUNT, date: '2026-10-01', amount: 1, memo: 'phone' })],
      device.deviceGUID,
    );
    const id = first.items[0].entityId as string;
    // Meanwhile the desktop adds a payee and flags the phone's transaction.
    io.files.set(
      `${DATA}/ACD9E8B4-8F14-601D-3F15-9A4E22298986/0-1,A-67_A-69.ydiff`,
      JSON.stringify({
        shortDeviceId: 'A',
        startVersion: '0-1,A-67',
        endVersion: '0-1,A-69',
        items: [
          {
            entityType: 'payee',
            entityId: 'P1',
            entityVersion: 'A-68',
            name: 'Grocer',
            enabled: true,
            autoFillCategoryId: 'A16',
          },
          { ...first.items[0], entityVersion: 'A-69', flag: 'Red' },
        ],
      }),
    );
    const next = await syncAs(
      io,
      [
        add({ accountId: ACCOUNT, date: '2026-10-02', amount: -1, payee: named('grocer') }),
        { edit: id, set: { memo: 'edited on phone' } },
      ],
      device.deviceGUID,
    );
    expect(next.published).toBe('0-1,A-69_0-4.ydiff');
    // Existing payee matched by name, so no new payee is created; it only learns the transaction's memo and amount.
    expect(next.items.filter((i) => i.entityType === 'payee')).toEqual([
      expect.objectContaining({
        entityId: 'P1',
        name: 'Grocer',
        autoFillCategoryId: 'A16',
        autoFillMemo: null,
        autoFillAmount: -1,
        entityVersion: '0-3',
      }),
    ]);
    expect(next.items.find((i) => i.entityType === 'transaction' && i.entityId !== id)).toMatchObject({
      payeeId: 'P1',
    });
    // Only the memo changed on the phone; the desktop's flag survives.
    expect(next.items.find((i) => i.entityId === id)).toMatchObject({
      memo: 'edited on phone',
      flag: 'Red',
      entityVersion: '0-4',
    });
  });

  it('never overwrites a diff that is already there', async () => {
    const io = loadFixture();
    const { device } = await syncAs(io);
    io.files.set(`${DATA}/${device.deviceGUID}/0-0,A-67_0-1.ydiff`, 'someone else');
    // A diff it can't read in its own folder: it publishes nothing until that is cleared up.
    await expect(syncAs(io, [add({ accountId: ACCOUNT, amount: 1 })], device.deviceGUID)).rejects.toThrow(
      /still syncing/,
    );
    expect(io.files.get(`${DATA}/${device.deviceGUID}/0-0,A-67_0-1.ydiff`)).toBe('someone else');
  });
});

describe('monthly budget', () => {
  it("works out each month with desktop's rules", async () => {
    const { lists } = await syncAs(sampleBudget());
    // August: 1000 in, 800 budgeted; groceries overspent by 50.
    expect(month(lists, '2026-08')).toMatchObject({ income: 1000, budgeted: 800, availableToBudget: 200 });
    expect(month(lists, '2026-08').categories[GROCERIES]).toEqual([300, -350, -50, 'cash']);

    // Overspending comes out of the next month, whatever account paid (desktop 4.3 has no card split),
    // and the category starts over at zero. Rent carries its overspending forward instead.
    expect(month(lists, '2026-09')).toMatchObject({
      notBudgetedLastMonth: 200,
      overspentLastMonth: 50,
      budgeted: 100,
      availableToBudget: 50,
    });
    expect(month(lists, '2026-09').categories[GROCERIES]).toEqual([100, -120, -20, 'cash']);
    expect(month(lists, '2026-09').categories[RENT]).toEqual([0, -30, -30, 'carry']);

    // Income for next month counts here; nothing is held back for November.
    expect(month(lists, '2026-10')).toMatchObject({
      overspentLastMonth: 20,
      income: 500,
      budgeted: 50,
      availableToBudget: 480,
    });
    expect(month(lists, '2026-10').categories[GROCERIES]).toEqual([50, -10, 40]);
    expect(month(lists, '2026-10').categories[DINING]).toEqual([0, -5, -5, 'cash']);
    expect(month(lists, '2026-10').categories[RENT]).toEqual([0, 0, -30, 'carry']);

    expect(month(lists, '2026-11')).toMatchObject({ overspentLastMonth: 5, budgeted: 200, availableToBudget: 275 });
    expect(month(lists, '2026-11').categories[DINING]).toEqual([200, 0, 200]);
  });

  it("publishes budgeted amounts without the month's list of rows", async () => {
    const io = sampleBudget();
    const { items, lists } = await syncAs(io, [
      { budget: 80.005, month: '2026-10', categoryId: GROCERIES },
      { budget: 900, month: '2026-11', categoryId: RENT },
    ]);
    expect(items[0]).toMatchObject({
      entityType: 'monthlyCategoryBudget',
      entityId: `MCB/2026-10/${GROCERIES}`,
      parentMonthlyBudgetId: 'MB/2026-10',
      categoryId: GROCERIES,
      budgeted: 80.01,
      overspendingHandling: null,
      isTombstone: false,
    });
    expect(items[1]).toMatchObject({
      entityId: `MCB/2026-11/${RENT}`,
      parentMonthlyBudgetId: 'MB/2026-11',
      budgeted: 900,
    });
    expect(items).toHaveLength(2);
    expect(items.some((i) => 'monthlySubCategoryBudgets' in i)).toBe(false);
    expect(month(lists, '2026-10').categories[GROCERIES]).toEqual([80.01, -10, 70.01]);
    // Rent still carries its overspending forward; only the arrow's visibility depends on the balance.
    expect(month(lists, '2026-11').categories[RENT]).toEqual([900, 0, 870, 'carry']);
  });

  it('creates the month first when it has no entity yet', async () => {
    const { items } = await syncAs(sampleBudget(), [{ budget: 10, month: '2026-12', categoryId: RENT }]);
    expect(items.map((i) => i.entityId)).toEqual(['MB/2026-12', `MCB/2026-12/${RENT}`]);
    expect(items[0]).toMatchObject({ entityType: 'monthlyBudget', month: '2026-12-01' });
  });

  it('keeps the carry-overspending setting when changing an amount', async () => {
    const { items } = await syncAs(sampleBudget(), [{ budget: 30, month: '2026-09', categoryId: RENT }]);
    expect(items[0]).toMatchObject({ entityId: `MCB/2026-09/${RENT}`, budgeted: 30, overspendingHandling: 'Confined' });
  });
});

describe('accounts', () => {
  it('totals balances and lists recent transactions', async () => {
    const { lists } = await syncAs(sampleBudget());
    const checking = register(lists, 'CHK');
    // 1000 - 350 - 500 - 30 + 500 - 15; the deleted transaction is left out.
    expect(checking).toMatchObject({ type: 'Checking', cleared: 0, uncleared: 605 });
    expect(checking.transactions.map((t) => t.id)).toEqual(['T8', 'T6', 'T5', 'T3', 'T2', 'T1']);
    expect(checking.transactions[0]).toMatchObject({ category: 'Split (2)', amount: -15, cleared: false });
    expect(checking.transactions[1]).toMatchObject({ category: 'Income for October', amount: 500 });
    expect(register(lists, 'VISA')).toMatchObject({ type: 'CreditCard', uncleared: -120 });
  });
});

describe('transfers', () => {
  it('writes both sides, pointing at each other, without a category between budget accounts', async () => {
    const { items, lists } = await syncAs(sampleBudget(), [
      add({
        transferAccountId: 'VISA',
        date: '2026-10-10',
        amount: -100,
        categoryId: GROCERIES,
        memo: 'card bill',
        cleared: true,
      }),
    ]);
    const [visaPayee, chkPayee, out, into] = items;
    // Neither account had a transfer payee yet, so both are created.
    expect(visaPayee).toMatchObject({
      entityType: 'payee',
      entityId: 'Payee/Transfer:VISA',
      name: 'Transfer : Visa',
      targetAccountId: 'VISA',
    });
    expect(chkPayee).toMatchObject({
      entityId: 'Payee/Transfer:CHK',
      name: 'Transfer : Checking',
      targetAccountId: 'CHK',
    });
    // The other side gets desktop's id for it.
    expect(into.entityId).toBe(`${out.entityId}_T_0`);
    expect(out).toMatchObject({
      accountId: 'CHK',
      amount: -100,
      payeeId: 'Payee/Transfer:VISA',
      targetAccountId: 'VISA',
      transferTransactionId: into.entityId,
      categoryId: null,
      cleared: 'Cleared',
      memo: 'card bill',
    });
    expect(into).toMatchObject({
      accountId: 'VISA',
      amount: 100,
      payeeId: 'Payee/Transfer:CHK',
      targetAccountId: 'CHK',
      transferTransactionId: out.entityId,
      categoryId: null,
      cleared: 'Uncleared',
      memo: 'card bill',
    });
    expect(items).toHaveLength(4);

    expect(register(lists, 'CHK')).toMatchObject({ cleared: -100, uncleared: 605 });
    expect(register(lists, 'VISA')).toMatchObject({ uncleared: -20 });
    expect(register(lists, 'CHK').transactions[0]).toMatchObject({ payee: 'Transfer : Visa', category: 'Transfer' });
    // Moving money between budget accounts does not touch the budget.
    expect(month(lists, '2026-10').categories[GROCERIES]).toEqual([50, -10, 40]);
    expect(lists.payees.some((p) => p.id.startsWith('Payee/Transfer:'))).toBe(false);
  });

  it('keeps the category on the budget side when money leaves the budget', async () => {
    const { items, lists } = await syncAs(sampleBudget(), [
      add({ transferAccountId: 'HOUSE', date: '2026-10-11', amount: -25, categoryId: GROCERIES }),
    ]);
    const txns = items.filter((i) => i.entityType === 'transaction');
    expect(txns[0]).toMatchObject({ accountId: 'CHK', categoryId: GROCERIES });
    expect(txns[1]).toMatchObject({ accountId: 'HOUSE', categoryId: null });
    expect(month(lists, '2026-10').categories[GROCERIES]).toEqual([50, -35, 15]);
  });
});

// What desktop couldn't read never gets into the log: the screens' change is refused where it is made.
describe('changes that cannot be written', () => {
  it('are refused when made, and everything else is written', async () => {
    const { items } = await syncAs(sampleBudget(), [
      add({ date: '15/10/2026', memo: 'bad date' }),
      add({ amount: Number.NaN, memo: 'bad amount' }),
      add({ accountId: '', memo: 'no account' }),
      add({ accountId: 'NOT-THERE', memo: 'gone account' }),
      add({ transferAccountId: 'NOT-THERE', memo: 'gone transfer account' }),
      add({ transferAccountId: 'CHK', memo: 'to itself' }),
      add({ amount: -2, memo: 'fine' }),
      { edit: 'T2', set: { date: 'yesterday' } },
      { edit: 'T2', set: { amount: Number.POSITIVE_INFINITY } },
      { budget: 1, month: '2026-13', categoryId: GROCERIES },
      { budget: Number.POSITIVE_INFINITY, month: '2026-10', categoryId: GROCERIES },
      { move: 5, month: '2026-10', from: GROCERIES, to: GROCERIES },
      { move: -5, month: '2026-10', from: GROCERIES, to: RENT },
      { note: 'x', month: 'Oct', categoryId: null },
    ]);
    expect(items.map((i) => i.memo)).toEqual(['fine']);
  });
});

describe('changing existing transactions', () => {
  it('edits only the changed fields of a transaction', async () => {
    const { items, lists } = await syncAs(sampleBudget(), [
      { edit: 'T2', set: { amount: -300, memo: ' weekly shop ', cleared: true, payee: named('Market') } },
    ]);
    const [payee, t] = items;
    expect(payee).toMatchObject({ entityType: 'payee', name: 'Market' });
    expect(t).toMatchObject({
      entityType: 'transaction',
      entityId: 'T2',
      amount: -300,
      memo: 'weekly shop',
      cleared: 'Cleared',
      categoryId: GROCERIES,
      accountId: 'CHK',
      payeeId: payee.entityId,
      date: '2026-08-03',
    });
    expect(month(lists, '2026-08').categories[GROCERIES]).toEqual([300, -300, 0]);
  });

  it('deletes both sides of a transfer and mirrors edits to the other side', async () => {
    const io = sampleBudget();
    const first = await syncAs(io, [add({ transferAccountId: 'VISA', date: '2026-10-10', amount: -100 })]);
    const me = first.device.deviceGUID;
    const [, , out, into] = first.items;

    const edit = await syncAs(
      io,
      [{ edit: out.entityId as string, set: { amount: -80, date: '2026-10-12', categoryId: GROCERIES } }],
      me,
    );
    const [a, b] = edit.items;
    expect(a).toMatchObject({ entityId: out.entityId, amount: -80, date: '2026-10-12', categoryId: null });
    expect(b).toMatchObject({ entityId: into.entityId, amount: 80, date: '2026-10-12', accountId: 'VISA' });

    const del = await syncAs(io, [{ remove: into.entityId as string }], me);
    expect(del.items.map((g) => [g.entityId, g.isTombstone])).toEqual([
      [into.entityId, true],
      [out.entityId, true],
    ]);
    expect(register(del.lists, 'CHK')).toMatchObject({ uncleared: 605, cleared: 0 });
  });

  it('changes nothing in a transaction already deleted elsewhere', async () => {
    const { published } = await syncAs(sampleBudget(), [{ edit: 'T9', set: { amount: 1 } }]);
    expect(published).toBeNull();
  });
});

describe('notes', () => {
  it('writes month and category notes and reads them back', async () => {
    const { items, lists } = await syncAs(sampleBudget(), [
      { budget: 60, month: '2026-10', categoryId: GROCERIES },
      { note: 'Diwali month', month: '2026-10', categoryId: null },
      { note: 'sweets', month: '2026-10', categoryId: GROCERIES },
    ]);
    // One category entity carries both the amount and the note.
    const groceries = items.filter((i) => i.entityId === `MCB/2026-10/${GROCERIES}`);
    expect(groceries).toHaveLength(1);
    expect(groceries[0]).toMatchObject({ budgeted: 60, note: 'sweets' });
    const monthItem = items.find((i) => i.entityId === 'MB/2026-10');
    expect(monthItem).toMatchObject({ entityType: 'monthlyBudget', note: 'Diwali month', month: '2026-10-01' });
    expect(monthItem).not.toHaveProperty('monthlySubCategoryBudgets');
    expect(month(lists, '2026-10')).toMatchObject({ note: 'Diwali month', notes: { [GROCERIES]: 'sweets' } });
    expect(month(lists, '2026-10').categories[GROCERIES][0]).toBe(60);
  });
});
