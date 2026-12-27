// @vitest-environment happy-dom
// The transaction sheet: what it starts with, what each tap does, what Save makes of it. The sheet is opened the way
// the app opens it, and a person's taps and typed keys are made on it (test/support/entry-sheet.tsx); a change it
// hands to the app is then made on a phone holding the budget, and what the phone shows is what is judged.
// The transaction-flow checks in entry.e2e.ts run the same flows in WebKit.
import { runs } from '../support/runs';
import '../support/dom';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { createBudget } from '../support/one-budget';
import { type Entity, MemoryIO } from '../../src/engine/sync';
import { openEntry } from '../support/entry-sheet';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { clearPhone, setPhonePrefs } from '../support/provider';

const IMMEDIATE_INCOME = 'Category/__ImmediateIncome__';
const DEFERRED_INCOME = 'Category/__DeferredIncome__';
/** A payee that fills in nothing but its category. */
const NO_AUTOFILL = { autoFillMemo: '', autoFillAmount: 0, rules: [], used: false };
const account = (id: string, name: string, onBudget: boolean) => ({
  id,
  name,
  onBudget,
  type: 'Checking',
  note: '',
  hidden: false,
  deletable: false,
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  nextCheckNumber: 1,
  toReconcile: [],
  transactions: [],
  more: false,
});
const lists = {
  accounts: [account('CHK', 'Checking', true), account('VISA', 'Visa', true), account('HOUSE', 'House', false)],
  categories: [
    { id: 'FOOD', name: 'Food', group: 'Everyday', income: false },
    { id: IMMEDIATE_INCOME, name: 'Income', group: 'Income', income: true },
    { id: DEFERRED_INCOME, name: 'Next Month Income', group: 'Income', income: true },
  ],
  payees: [
    { ...NO_AUTOFILL, id: 'P1', name: 'Shop', autoFillCategoryId: 'FOOD' },
    { ...NO_AUTOFILL, id: 'P2', name: 'Employer', autoFillCategoryId: IMMEDIATE_INCOME },
    { ...NO_AUTOFILL, id: 'P3', name: 'Ghost', autoFillCategoryId: 'GONE' },
  ],
  currency: currencyOf('en_US', null, 'en_US'),
  months: [],
  today: '2026-10-22',
  newTransactionAccount: 'CHK',
};

const sheets: Awaited<ReturnType<typeof openEntry>>[] = [];
const sheet = async (options?: Parameters<typeof openEntry>[1]) =>
  sheets[sheets.push(await openEntry(lists, options)) - 1];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 17) });
  // The sums typed below need the pad's maths keys (Settings > Calculator Keys, off by default).
  setPhonePrefs({ mathKeys: true });
});
afterEach(async () => {
  for (const s of sheets.splice(0)) await s.close();
  clearPhone();
  vi.useRealTimers();
});

/** The budget behind `lists`, holding `row` as desktop stores it (a transfer with both sides). */
function budgetWith(row?: Transaction): Map<string, Entity> {
  const list: Record<string, unknown>[] = [
    ...lists.accounts.map((a) => ({
      entityType: 'account',
      entityId: a.id,
      accountName: a.name,
      onBudget: a.onBudget,
    })),
    ...lists.payees.map((p) => ({ entityType: 'payee', entityId: p.id, name: p.name })),
  ];
  if (row) {
    const side = (id: string, accountId: string, to: string | null, amount: number, partner: string | null) => ({
      entityType: 'transaction',
      entityId: id,
      accountId,
      date: row.date,
      amount,
      payeeId: to ? `Payee/Transfer:${to}` : row.payee ? (row.payeeId ?? 'TYPED') : null,
      categoryId: row.categoryId,
      memo: row.memo,
      cleared: row.cleared ? 'Cleared' : 'Uncleared',
      flag: row.flag,
      targetAccountId: to,
      transferTransactionId: partner,
    });
    const other = row.id.endsWith('_T_0') ? row.id.slice(0, -4) : `${row.id}_T_0`;
    if (!row.transferAccountId && row.payee && !row.payeeId)
      list.push({ entityType: 'payee', entityId: 'TYPED', name: row.payee });
    list.push(side(row.id, row.accountId, row.transferAccountId, row.amount, row.transferAccountId && other));
    if (row.transferAccountId) list.push(side(other, row.transferAccountId, row.accountId, -row.amount, row.id));
  }
  return new Map(list.map((e) => [String(e.entityId), { entityVersion: 'A-1', ...e } as unknown as Entity]));
}
/** A phone holding the budget behind `lists` (and `row`), loaded from its own copy, with no signal. */
async function phoneWith(row?: Transaction) {
  const origin = new Origin(new MemoryIO());
  origin.online = false;
  origin.data.set('dollar-duty.open', BUDGET);
  origin.cache.set(BUDGET, [...budgetWith(row).values()]);
  const budget = createBudget(origin.tab());
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true), { interval: 1 });
  return budget;
}
const FIELDS = ['date', 'amount', 'memo', 'cleared', 'flag', 'categoryId', 'payee', 'transferAccountId'] as const;
type Hands = Awaited<ReturnType<typeof openEntry>>;
/** What Save, after `touch`, changes of `row` as the phone then shows it: the fields that now differ, with their values. */
async function changesOf(
  row: Transaction,
  touch: (hands: Hands) => Promise<unknown> = async () => {},
): Promise<Partial<Transaction>> {
  const hands = await sheet({ editing: row });
  await touch(hands);
  const change = await hands.save();
  if (!change) return {};
  const budget = await phoneWith(row);
  budget.change(change);
  const view = budget.view();
  if (view.waiting === 0) return {};
  const now = view.accounts.flatMap((a) => a.transactions).find((t) => t.id === row.id)!;
  const shownBefore = { ...row, payee: row.transferAccountId ? now.payee : row.payee, memo: row.memo || null };
  return Object.fromEntries(
    FIELDS.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(shownBefore[k])).map((k) => [k, now[k]]),
  );
}
/** What Save, after `touch`, enters as a new transaction, as the phone's list of what waits to upload shows it. */
async function added(touch: (hands: Hands) => Promise<unknown>): Promise<Transaction> {
  const hands = await sheet();
  await touch(hands);
  const change = await hands.save();
  expect(change).toBeDefined();
  const budget = await phoneWith();
  budget.change(change as Change);
  return budget.view().unsent[0];
}

const centsOf = fc.integer({ min: 1, max: 1_000_000 });
const date = fc.constantFrom('2026-09-30', '2026-10-01', '2026-10-17');
const text = fc.constantFrom('', 'a', '  spaced  ', 'Shop');
/** An amount in cents as the pad takes it: its digits. */
const typed = (cents: number) => String(cents);

const entry: fc.Arbitrary<Transaction> = fc
  .record({
    cents: centsOf,
    negative: fc.boolean(),
    date,
    memo: fc.constantFrom(null, 'm', 'note'),
    cleared: fc.boolean(),
    flag: fc.constantFrom(null, 'Red', 'Blue'),
    payee: fc.constantFrom({ id: 'P1', name: 'Shop' }, { id: null, name: 'Typed name' }, { id: null, name: '' }),
    categoryId: fc.constantFrom(null, 'FOOD', IMMEDIATE_INCOME),
    transfer: fc.constantFrom(null, 'VISA', 'HOUSE'),
  })
  .map((r) => ({
    id: 'T1',
    accountId: 'CHK',
    accountName: 'Checking',
    state: 'synced' as const,
    payeeId: r.transfer ? null : r.payee.id,
    categoryId: r.transfer ? null : r.categoryId,
    transferAccountId: r.transfer,
    split: false,
    date: r.date,
    payee: r.transfer ? '' : r.payee.name,
    category: '',
    memo: r.memo,
    amount: (r.negative ? -r.cents : r.cents) / 100,
    cleared: r.cleared,
    reconciled: false,
    flag: r.flag,
  }));

/** A transaction with no payee at all: nothing to change when only the other fields are. */
const payeeless = (e: Transaction) => !e.transferAccountId && !e.payee;
/** The row as its register shows it: a transfer seen from its other side is the other account's row, with the amount the other way. */
const seen = (e: Transaction, side: 'this' | 'other'): Transaction =>
  side === 'other' && e.transferAccountId
    ? { ...e, id: `${e.id}_T_0`, accountId: e.transferAccountId, transferAccountId: e.accountId, amount: -e.amount }
    : e;
const fromSide = fc.constantFrom<'this' | 'other'>('this', 'other');
const cents = (amount: number) => Math.round(Math.abs(amount) * 100);

describe('opening the sheet on an existing transaction', () => {
  it('Save with nothing touched changes nothing, for any transaction seen from either side', async () => {
    await fc.assert(
      fc.asyncProperty(entry, fromSide, async (e, seenFrom) => {
        expect(await changesOf(seen(e, seenFrom))).toEqual({});
      }),
      { numRuns: runs(40) },
    );
  });

  it('Save on an untouched transaction with no payee sends nothing (it used to send payeeId/payeeName null)', async () => {
    const e = {
      id: 'T1',
      accountId: 'CHK',
      accountName: 'Checking',
      state: 'synced',
      payeeId: null,
      categoryId: null,
      transferAccountId: null,
      split: false,
      date: '2026-10-01',
      payee: '',
      category: '',
      memo: null,
      amount: -5,
      cleared: false,
      reconciled: false,
      flag: null,
    } as Transaction;
    expect(await changesOf(e)).toEqual({});
  });

  it('changing one field changes only that field', async () => {
    await fc.assert(
      fc.asyncProperty(
        entry.filter((e) => !e.transferAccountId && !payeeless(e)),
        async (e) => {
          expect(
            Object.keys(await changesOf(e, (h) => h.date(e.date === '2026-10-01' ? '2026-10-02' : '2026-10-01'))),
          ).toEqual(['date']);
          expect(Object.keys(await changesOf(e, (h) => h.memo(`${e.memo ?? ''}x`)))).toEqual(['memo']);
          expect(Object.keys(await changesOf(e, (h) => h.cleared(!e.cleared)))).toEqual(['cleared']);
          expect(Object.keys(await changesOf(e, (h) => h.flag(e.flag === 'Red' ? 'Blue' : 'Red')))).toEqual(['flag']);
          expect(Object.keys(await changesOf(e, (h) => h.amount(typed(cents(e.amount) + 100))))).toEqual(['amount']);
        },
      ),
      { numRuns: runs(15) },
    );
  }, 60_000);

  it('a transfer is only ever saved with an amount for the side it was opened from', async () => {
    await fc.assert(
      fc.asyncProperty(
        entry.filter((e) => e.transferAccountId !== null),
        fromSide,
        centsOf,
        async (e, seenFrom, newCents) => {
          const row = seen(e, seenFrom);
          const changes = await changesOf(row, (h) => h.amount(typed(newCents)));
          expect(Object.keys(changes).every((k) => k === 'amount')).toBe(true);
          if (changes.amount !== undefined) expect(Math.sign(changes.amount)).toBe(Math.sign(row.amount));
        },
      ),
      { numRuns: runs(20) },
    );
  });
});

describe('protecting reconciled transactions', () => {
  const reconciled = {
    id: 'T1',
    accountId: 'CHK',
    accountName: 'Checking',
    state: 'synced',
    payeeId: 'P1',
    categoryId: 'FOOD',
    transferAccountId: null,
    split: false,
    date: '2026-10-01',
    payee: 'Shop',
    category: 'Food',
    memo: null,
    amount: -5,
    cleared: true,
    reconciled: true,
    flag: null,
  } as Transaction;

  it('asks before changing its amount', async () => {
    const hands = await sheet({ editing: reconciled });
    await hands.amount('1000');
    expect(await hands.save({ ask: true })).toBeUndefined();
    expect(hands.asksForReconciled()).toBe(true);
  });

  it('rolls the calendar to a month and year years away, and a day picked there is the date', async () => {
    const entered = await added(async (hands) => {
      await hands.amount('500');
      await hands.category('Food');
      await hands.tapDate();
      expect(hands.calendarShown()).toEqual({ title: 'October 2026', wheels: false });
      await hands.rollTo(2024, 'March');
      expect(hands.calendarShown()).toEqual({ title: 'March 2024', wheels: false });
      await hands.day('2024-03-09');
    });
    expect(entered.date).toBe('2024-03-09');
  });

  it('offers Never and every repeat but Once, which a one-off transaction already is', async () => {
    const hands = await sheet();
    const offered = hands.repeatOffered();
    expect(offered[0]).toBe('Never');
    expect(offered).not.toContain('Once');
    expect(offered).toContain('Daily');
    expect(offered).toHaveLength(13);
  });

  it('opens the month and year wheels on the month and year shown', async () => {
    const hands = await sheet();
    await hands.tapDate();
    await hands.openWheels();
    expect(hands.calendarShown().wheels).toBe(true);
    expect(hands.wheelsOn()).toEqual({ month: 'October', year: '2026' });
  });

  it('asks before changing its date', async () => {
    const hands = await sheet({ editing: reconciled });
    await hands.date('2026-10-02');
    expect(await hands.save({ ask: true })).toBeUndefined();
    expect(hands.asksForReconciled()).toBe(true);
  });

  it('saves the change once the person confirms', async () => {
    const hands = await sheet({ editing: reconciled });
    await hands.amount('1000');
    expect(await hands.save()).toMatchObject({ edit: 'T1', set: { amount: -10 } });
  });

  it('does not ask when its amount and date are untouched', async () => {
    const hands = await sheet({ editing: reconciled });
    expect(await hands.save()).toBeDefined();
    expect(hands.asksForReconciled()).toBe(false);
  });
});

describe('the date a new transaction opens on', () => {
  /** Enters a minimal new transaction on a sheet started with `options`, and gives the date it is saved with. */
  async function savedDate(options?: Parameters<typeof sheet>[0]) {
    const hands = await sheet(options);
    await hands.amount('1000');
    await hands.category('Food');
    const change = await hands.save();
    expect(change).toBeDefined();
    return (change as Extract<Change, { add: unknown }>).add.date;
  }

  it('is the start date the sheet is given', async () => {
    expect(await savedDate({ startDate: '2026-10-03' })).toBe('2026-10-03');
  });

  it('is today when no start date is given', async () => {
    expect(await savedDate()).toBe(lists.today);
  });

  it("an edit keeps the transaction's own date, whatever the start date", async () => {
    const editing = { ...fc.sample(entry, 1)[0], date: '2026-09-30' };
    const hands = await sheet({ editing, startDate: '2026-10-03' });
    const change = await hands.save();
    expect(JSON.stringify(change ?? {})).not.toContain('2026-10-03');
  });
});

describe('saving a new transaction', () => {
  it('spending is negative, inflow positive, the amount is what was typed, and text is trimmed', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'out' | 'in'>('out', 'in'),
        centsOf,
        text,
        text,
        async (kind, amount, memo, name) => {
          const t = await added(async (h) => {
            await h.kind(kind);
            await h.amount(typed(amount));
            await h.memo(memo);
            if (name) await (name === 'Shop' ? h.payee('Shop') : h.newPayee(name));
            await h.category('Food');
          });
          expect(t.amount).toBe((kind === 'in' ? amount : -amount) / 100);
          expect(t.memo).toBe(memo.trim() || null);
          expect(t.payee).toBe(name.trim());
          expect(t.transferAccountId).toBeNull();
          for (const s of sheets.splice(0)) await s.close();
        },
      ),
      { numRuns: runs(10) },
    );
  }, 60_000);

  it('a transfer carries no payee, and a category only when it crosses the budget boundary', async () => {
    for (const [to, crosses] of [
      ['Visa', false],
      ['House', true],
    ] as const) {
      const hands = await sheet();
      await hands.payee('Shop');
      await hands.transferBetweenAccounts();
      await hands.to(to);
      await hands.amount('1000');
      expect('Category' in hands.rows()).toBe(crosses);
      if (crosses) await hands.category('Food');
      const budget = await phoneWith();
      budget.change((await hands.save())!);
      const t = budget.view().unsent[0];
      expect(t.transferAccountId).toBe(crosses ? 'HOUSE' : 'VISA');
      // Desktop's transfer payee, not the Shop picked before the form became a transfer.
      expect(t.payeeId).not.toBe('P1');
      expect(t.payee).toMatch(/^Transfer : /);
      expect(t.categoryId).toBe(crosses ? 'FOOD' : null);
    }
  });

  it('can be saved with a zero or blank amount, but not a negative one or a transfer to nowhere', async () => {
    const hands = await sheet();
    expect(hands.saveEnabled()).toBe(true);
    await hands.amount('0');
    expect(hands.saveEnabled()).toBe(true);
    // 0.05 − 0.10
    await hands.keys('5', '−', '1', '0');
    expect(hands.saveEnabled()).toBe(false);
    await hands.amount('500');
    expect(hands.saveEnabled()).toBe(true);
    await hands.kind('transfer');
    expect(hands.saveEnabled()).toBe(false);
    await hands.to('Visa');
    expect(hands.saveEnabled()).toBe(true);
  });

  it('shows a sum with × and ÷ as typed, and = settles it to one amount that can be saved', async () => {
    const hands = await sheet();
    await hands.amount('');
    await hands.keys('1', '2', '5', '0', '×', '3');
    expect(hands.amountShown()).toBe('12.50×3');
    expect(hands.saveEnabled()).toBe(true);
    await hands.keys('=');
    expect(hands.amountShown()).toBe('37.50');
    await hands.keys('÷', '4', '=');
    expect(hands.amountShown()).toBe('9.38');
  });

  it('asks before saving one the budget needs a category for without one, and saves it as it is if told to', async () => {
    const hands = await sheet();
    await hands.amount('500');
    await hands.newPayee('Corner Shop');
    expect(await hands.save({ ask: true })).toBeUndefined();
    expect(hands.asksForCategory()).toBe(true);
    const change = await hands.save();
    expect(change && 'add' in change && change.add.categoryId).toBeNull();
  });

  it('stays open with a reason when the phone refuses the save, and Save retries', async () => {
    let attempts = 0;
    const hands = await openEntry(lists, {
      onSave: () => {
        attempts += 1;
        return { saved: false, problem: { kind: 'not-saved', reason: 'The quota has been exceeded.' } };
      },
    });
    await hands.amount('500');
    await hands.category('Food');
    const change = await hands.save();
    expect(change && 'add' in change).toBe(true);
    expect(attempts).toBe(1);
    expect(hands.saveError()).toContain('Not saved');
    expect(hands.saveEnabled()).toBe(true);
    await hands.save();
    expect(attempts).toBe(2);
  });
});

describe('what each tap does', () => {
  it('picking a payee fills in its usual category once, and income categories make it an inflow', async () => {
    const shop = await sheet();
    await shop.payee('Shop');
    expect(shop.rows().Category).toBe('Food');
    expect(shop.kindShown()).toBe('out');
    const employer = await sheet();
    await employer.payee('Employer');
    expect(employer.rows().Category).toBe('Income');
    expect(employer.kindShown()).toBe('in');
    const chosen = await sheet();
    await chosen.category('Food');
    await chosen.payee('Employer');
    expect(chosen.rows().Category).toBe('Food');
    expect(chosen.kindShown()).toBe('out');
    const ghost = await sheet();
    await ghost.payee('Ghost');
    expect(ghost.rows().Category).toBe('');
    const typedName = await sheet();
    await typedName.newPayee('Typed');
    expect(typedName.rows().Category).toBe('');
  });

  it('Transfer Between Accounts turns the form into a transfer, with To still to pick', async () => {
    const hands = await sheet();
    await hands.payee('Shop');
    await hands.transferBetweenAccounts();
    expect(hands.kindShown()).toBe('transfer');
    expect(hands.rows().To).toBe('');
    await hands.amount('500');
    expect(hands.saveEnabled()).toBe(false);
  });

  it('only a new transaction or an existing transfer may be a transfer', async () => {
    // Offering it on an existing spending made Save clear its category and keep it a payee transaction.
    const spending = {
      id: 'T1',
      accountId: 'CHK',
      accountName: 'Checking',
      state: 'synced',
      date: '2026-10-01',
      amount: -50,
      payee: 'Shop',
      payeeId: 'P1',
      categoryId: 'FOOD',
      category: 'Food',
      transferAccountId: null,
      split: false,
      memo: null,
      cleared: false,
      flag: null,
    } as Transaction;
    const fresh = await sheet();
    expect(fresh.kindsOffered()).toContain('transfer');
    expect(await fresh.transferOffered()).toBe(true);
    const existing = await sheet({ editing: spending });
    expect(existing.kindsOffered()).not.toContain('transfer');
    expect(await existing.transferOffered()).toBe(false);
    const transfer = await sheet({
      editing: { ...spending, payee: '', payeeId: null, categoryId: null, transferAccountId: 'VISA' },
    });
    expect(transfer.kindLocked()).toBe(true);
  });

  it('an income category makes a spending form an inflow, but never changes a transfer', async () => {
    const spending = await sheet();
    await spending.category('Next Month Income');
    expect(spending.kindShown()).toBe('in');
    const transfer = await sheet();
    await transfer.kind('transfer');
    await transfer.to('House');
    await transfer.category('Next Month Income');
    expect(transfer.kindShown()).toBe('transfer');
    const food = await sheet();
    await food.category('Food');
    expect(food.kindShown()).toBe('out');
  });

  it('choosing the From account that is also the To account clears To', async () => {
    const hands = await sheet();
    await hands.kind('transfer');
    await hands.to('Visa');
    await hands.from('House');
    expect(hands.rows()).toMatchObject({ From: 'House (tracking)', To: 'Visa' });
    await hands.from('Visa');
    expect(hands.rows()).toMatchObject({ From: 'Visa', To: '' });
  });

  it('whatever is tapped, in any order: the pad and calendar are never open together, and pushing a page closes both', async () => {
    const taps = fc.constantFrom('amount', 'date', 'payee', 'category', 'account', 'back');
    await fc.assert(
      fc.asyncProperty(fc.array(taps, { maxLength: 12 }), async (sequence) => {
        const hands = await sheet();
        for (const tap of sequence) {
          const onForm = hands.pages() === 1;
          if (tap === 'back') {
            if (!onForm) await hands.back();
          } else if (onForm) {
            if (tap === 'amount') await hands.tapAmount();
            else if (tap === 'date') await hands.tapDate();
            else {
              await hands.push(tap === 'payee' ? 'Payee' : tap === 'category' ? 'Category' : 'Account');
              expect(hands.state()).toEqual({ pad: false, calendar: false });
            }
          }
          const { pad, calendar } = hands.state();
          expect(pad && calendar).toBe(false);
          if (tap === 'amount' && onForm) expect(hands.state()).toEqual({ pad: true, calendar: false });
        }
        for (const s of sheets.splice(0)) await s.close();
      }),
      { numRuns: runs(25) },
    );
  });
});
