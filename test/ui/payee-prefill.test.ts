// @vitest-environment happy-dom
// A new transaction's prefilled payee, suggested from the person's recent transactions (src/engine/budget/view/payee-prefill.ts),
// shown with no Suggested mark, and that edits and schedules never prefill (src/ui/sheets/entry/entry-form.ts).
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { DESKTOP_AUTOFILL } from '../../src/engine/budget/changes';
import { guessPayee } from '../../src/engine/budget/view';
import type { Payee, Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import type { Entity } from '../../src/engine/sync';
import { openEntry } from '../support/entry-sheet';
import { readBudget } from '../../src/engine/budget/view/view';
import { entryReducer, initialForm, type Lists, prefillSuggestedPayee } from '../../src/ui/sheets/entry/entry-form';

const TODAY = '2026-12-20';
const DAY = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const dateAgo = (days: number) => new Date((dayNumber(TODAY) - days) * DAY).toISOString().slice(0, 10);

let nextId = 0;
const tx = (payeeId: string, payee: string, daysAgo: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `T${nextId++}`,
  accountId: 'CHK',
  accountName: 'Checking',
  date: dateAgo(daysAgo),
  amount: -10,
  payee,
  payeeId,
  category: '',
  categoryId: null,
  transferAccountId: null,
  memo: null,
  cleared: true,
  reconciled: false,
  flag: null,
  split: false,
  state: 'synced',
  ...extra,
});

describe('guessPayee ranks recent payees', () => {
  it('prefers recent uses over older ones', () => {
    const older = [31, 62, 80].map((d) => tx('A', 'Alder', d));
    const recent = [5, 10, 15].map((d) => tx('B', 'Birch', d));
    expect(guessPayee([...older, ...recent], TODAY)).toEqual({ id: 'B', name: 'Birch' });
  });

  it('doubles the weight of uses on the same weekday as today', () => {
    // 7, 14 and 21 days ago are the same weekday as today; 6, 13 and 20 are a day off and slightly newer.
    const sameWeekday = [7, 14, 21].map((d) => tx('A', 'Alder', d));
    const otherWeekday = [6, 13, 20].map((d) => tx('B', 'Birch', d));
    expect(guessPayee([...sameWeekday, ...otherWeekday], TODAY)?.id).toBe('A');
  });

  it('needs at least 3 uses in the last 90 days', () => {
    expect(guessPayee([tx('A', 'Alder', 5), tx('A', 'Alder', 10)], TODAY)).toBeNull();
    expect(guessPayee([tx('A', 'Alder', 5), tx('A', 'Alder', 10), tx('A', 'Alder', 120)], TODAY)).toBeNull();
    expect(guessPayee([tx('A', 'Alder', 5), tx('A', 'Alder', 10), tx('A', 'Alder', 15)], TODAY)?.id).toBe('A');
  });

  it('ignores transfers, starting balances and reconciliation adjustments', () => {
    const transfers = [
      ...[3, 8, 13].map((d) => tx('A', 'Alder', d, { transferAccountId: 'SAV' })),
      ...[4, 9, 14].map((d) => tx('Payee/Transfer:SAV', 'Transfer : Savings', d)),
    ];
    expect(guessPayee(transfers, TODAY)).toBeNull();
    expect(guessPayee([...transfers.slice(0, 3), tx('A', 'Alder', 5), tx('A', 'Alder', 10)], TODAY)).toBeNull();
    const adjustments = ['Starting Balance', 'Reconciliation Balance Adjustment', 'Manual Balance Adjustment'].flatMap(
      (name, i) => [3, 8, 13].map((d) => tx(`S${i}`, name, d)),
    );
    expect(guessPayee(adjustments, TODAY)).toBeNull();
  });

  it('ignores payees used only for income', () => {
    const income = [2, 4, 6].map((d) => tx('PAY', 'Acme Payroll', d, { amount: 100 }));
    expect(guessPayee(income, TODAY)).toBeNull();
    const spending = [20, 25, 30].map((d) => tx('SHOP', 'Market', d, { amount: -20 }));
    expect(guessPayee([...income, ...spending], TODAY)?.id).toBe('SHOP');
  });

  it('breaks a tie in favour of the most recent payee', () => {
    // 12 uses 30 days ago weigh 12 * 0.5 = 6; 3 uses today weigh 3 * (1 * 2) = 6.
    const older = Array.from({ length: 12 }, () => tx('A', 'Alder', 30));
    const newer = Array.from({ length: 3 }, () => tx('Z', 'Zebra', 0));
    expect(guessPayee([...older, ...newer], TODAY)?.id).toBe('Z');
  });

  it('is attached to the budget view read with today, never counting deleted or scheduled entries', () => {
    const accountEntity = {
      entityId: 'CHK',
      entityType: 'account',
      accountName: 'Checking',
      accountType: 'Checking',
      onBudget: true,
    };
    const payeeEntity = { entityId: 'P1', entityType: 'payee', name: 'Alder', enabled: true };
    const row = (id: string, daysAgo: number, extra: Partial<Entity> = {}): Entity => ({
      entityId: id,
      entityType: 'transaction',
      accountId: 'CHK',
      date: dateAgo(daysAgo),
      amount: -10,
      payeeId: 'P1',
      ...extra,
    });
    const view = (rows: Entity[]) => {
      const entities = [accountEntity, payeeEntity, ...rows].map((e) => ({ entityVersion: 'A-1', ...e }) as Entity);
      return readBudget(
        new Map(entities.map((e) => [String(e.entityId), e])),
        undefined,
        {},
        '2026-12',
        'ynab4',
        {},
        TODAY,
      );
    };
    const two = [row('T1', 5), row('T2', 10)];
    expect(view(two).payeeSuggestion).toBeNull();
    const deleted = row('DEL', 1, { isTombstone: true });
    const scheduled: Entity = {
      entityId: 'SCH',
      entityType: 'scheduledTransaction',
      accountId: 'CHK',
      date: dateAgo(1),
      amount: -10,
      payeeId: 'P1',
      frequency: 'Monthly',
    };
    expect(view([...two, deleted, scheduled]).payeeSuggestion).toBeNull();
    expect(view([...two, row('T3', 1)]).payeeSuggestion).toEqual({ id: 'P1', name: 'Alder' });
    expect(readBudget(new Map(), undefined, {}, '2026-12').payeeSuggestion).toBeUndefined();
  });
});

const account = (id: string, onBudget = true) => ({
  id,
  name: id,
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
const category = (id: string, name: string, income = false) => ({
  id,
  name,
  group: income ? 'Income' : 'Everyday',
  income,
});
const payee = (id: string, name: string, autoFillCategoryId: string | null): Payee => ({
  id,
  name,
  autoFillCategoryId,
  autoFillMemo: '',
  autoFillAmount: 0,
  rules: [],
  used: true,
});
const categories = [category('GROC', 'Groceries'), category('RENT', 'Rent'), category('INCOME', 'Income', true)];
const payees = [
  payee('TJ', "Trader Joe's", 'GROC'),
  payee('LAND', 'Landlord', 'RENT'),
  payee('KROGER', 'Kroger 0412', null),
  payee('JOB', 'Acme Payroll', 'INCOME'),
];
const lists = {
  accounts: [account('CHK'), account('HOUSE', false)],
  categories,
  payees,
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Lists;
const ALL = { category: true, memo: true, amount: true };
const suggestion = { id: 'TJ', name: "Trader Joe's" };
const prefill = (
  suggestion: { id: string; name: string } | null,
  form = initialForm(null, 'CHK', TODAY),
  autofill = DESKTOP_AUTOFILL,
) => prefillSuggestedPayee(form, lists, autofill, suggestion);

describe('a new transaction is prefilled with the suggested payee and its usual category', () => {
  it('fills only payee and category, both marked Suggested, and never the amount or memo', () => {
    const f = prefill(suggestion, initialForm(null, 'CHK', TODAY), ALL);
    expect(f.payee).toEqual(suggestion);
    expect(f.payeeSuggested).toBe(true);
    expect([f.categoryId, f.categoryGuess]).toEqual(['GROC', { categoryId: 'GROC', why: 'usual' }]);
    expect([f.amountText, f.memo]).toEqual(['', '']);
    expect(prefill(null).payee).toBeNull();
  });

  it('falls back to the category guess for a payee with no category of its own', () => {
    const f = prefill({ id: 'KROGER', name: 'Kroger 0412' });
    expect([f.payee?.id, f.categoryId, f.categoryGuess?.why]).toEqual(['KROGER', 'GROC', 'keyword']);
  });

  it('keeps a category context and prefills the payee only when its category fits', () => {
    const rent = initialForm(null, 'CHK', TODAY, TODAY, false, { id: 'RENT', income: false });
    const kept = prefill(suggestion, rent);
    expect([kept.payee, kept.categoryId, kept.categoryGuess ?? null]).toEqual([null, 'RENT', null]);
    const fits = prefill({ id: 'LAND', name: 'Landlord' }, rent);
    expect([fits.payee?.id, fits.payeeSuggested, fits.categoryId, fits.categoryGuess ?? null]).toEqual([
      'LAND',
      true,
      'RENT',
      null,
    ]);
    const income = initialForm(null, 'CHK', TODAY, TODAY, false, { id: 'INCOME', income: true });
    expect(prefill(suggestion, income).payee).toBeNull();
  });

  it('keeps an account context, and fills no category off budget or with autofill off', () => {
    const house = initialForm(null, 'HOUSE', TODAY);
    const offBudget = prefill(suggestion, house);
    expect([offBudget.accountId, offBudget.payee?.id, offBudget.categoryId]).toEqual(['HOUSE', 'TJ', '']);
    const off = prefill(suggestion, initialForm(null, 'CHK', TODAY), { ...ALL, category: false });
    expect([off.payee?.id, off.categoryId]).toEqual(['TJ', '']);
  });

  it('drops the Suggested mark once the payee is picked, and replaces its category', () => {
    const prefilled = prefill(suggestion);
    const picked = entryReducer(prefilled, {
      type: 'pickPayee',
      payee: { id: 'LAND', name: 'Landlord' },
      lists,
      autofill: DESKTOP_AUTOFILL,
      fresh: true,
    });
    expect([picked.payee?.id, picked.payeeSuggested, picked.categoryId, picked.categoryGuess]).toEqual([
      'LAND',
      false,
      'RENT',
      null,
    ]);
  });

  it('keeps the prefilled category when another payee with no category of its own is picked', () => {
    const prefilled = prefill(suggestion);
    const fresh = entryReducer(prefilled, {
      type: 'pickPayee',
      payee: { id: null, name: 'Corner Shop' },
      lists,
      autofill: DESKTOP_AUTOFILL,
      fresh: true,
    });
    expect([fresh.payee?.name, fresh.payeeSuggested, fresh.categoryId]).toEqual(['Corner Shop', false, 'GROC']);
    const known = entryReducer(prefilled, {
      type: 'pickPayee',
      payee: { id: 'KROGER', name: 'Kroger 0412' },
      lists,
      autofill: DESKTOP_AUTOFILL,
      fresh: true,
    });
    expect(known.categoryId).toBe('GROC');
  });
});

let open: Awaited<ReturnType<typeof openEntry>> | undefined;
afterEach(async () => {
  await open?.close();
  open = undefined;
});
const sheetLists = (payeeSuggestion: { id: string; name: string } | null = suggestion) => ({
  ...lists,
  months: [],
  today: TODAY,
  newTransactionAccount: 'CHK',
  payeeSuggestion,
});
const scheduledRow = {
  ...tx('', '', 0),
  id: 'SCH',
  payee: '',
  payeeId: null,
  category: '',
  categoryId: null,
  frequency: 'Monthly',
  next: [],
} as unknown as Transaction;

describe('the entry sheet prefills only a new transaction', () => {
  it('shows the suggested payee and category with no Suggested mark, no amount and nothing saved yet', async () => {
    open = await openEntry(sheetLists());
    expect(open.rows().Payee).toBe("Trader Joe's");
    expect(open.rows().Category).toBe('Groceries');
    expect(open.host.querySelectorAll('.dd-suggested')).toHaveLength(0);
    expect(open.amountShown()).toBe('0.00');
    expect(open.saved).toHaveLength(0);
  });

  it('shows no Suggested mark on a guessed category the prefill filled in', async () => {
    open = await openEntry(sheetLists({ id: 'KROGER', name: 'Kroger 0412' }));
    expect(open.rows()).toMatchObject({ Payee: 'Kroger 0412', Category: 'Groceries' });
    expect(open.host.querySelectorAll('.dd-suggested')).toHaveLength(0);
  });

  it('does not prefill when editing a transaction or a scheduled one', async () => {
    const existing = {
      ...tx('', '', 0),
      id: 'E1',
      payee: '',
      payeeId: null,
      category: '',
      categoryId: null,
    } as Transaction;
    open = await openEntry(sheetLists(), { editing: existing });
    expect(open.rows()).toMatchObject({ Payee: '', Category: '' });
    await open.close();
    open = await openEntry(sheetLists(), { editing: scheduledRow });
    expect(open.rows()).toMatchObject({ Payee: '', Category: '' });
  });
});
