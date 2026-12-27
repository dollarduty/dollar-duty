// Record payment's suggestion (engine/budget/plan/card-payment.ts), then the transfer both views save from it.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import type { Account, Rules, Scheduled } from '../../src/engine/budget/model';
import type { BudgetView } from '../../src/engine/budget/session';
import { cardOfPayment, cardPayment, paymentNote } from '../../src/engine/budget/plan';
import { saveTransaction } from '../../src/engine/edit';
import { addChange, paymentRow, rowProblem } from '../../src/desktop/model/register';
import { askPayment, takePayment } from '../../src/desktop/model/start-payment';
import { deriveEntry, initialForm, isPayment, paymentForm } from '../../src/ui/sheets/entry/entry-form';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const TODAY = '2026-12-22';
const account = (id: string, type: string, balance: number, more: Partial<Account> = {}) =>
  ({ id, name: id, type, balance, onBudget: true, ...more }) as Account;
const viewOf = ({
  balance = -841.1,
  available = 191.1 as number | null,
  rules = 'nynab' as Rules,
  card = {} as Partial<Account>,
  scheduled = [] as Partial<Scheduled>[],
} = {}) => ({
  accounts: [account('CHK', 'Checking', 5000), account('CARD', 'CreditCard', balance, card)],
  months: [
    { month: '2026-11', categories: { 'Category/PreYNABDebt/CARD': [0, 0, 999] } },
    { month: '2026-12', categories: available === null ? {} : { 'Category/PreYNABDebt/CARD': [0, 0, available] } },
  ] as unknown as BudgetView['months'],
  scheduled: scheduled as Scheduled[],
  rules,
  currency: { digits: 2 },
  today: TODAY,
});

describe('the amount', () => {
  it('is what the payment category holds this month, as YNAB fills in ($191.10 on a card owing $841.10)', () =>
    expect(cardPayment(viewOf(), 'CARD')).toMatchObject({ amount: 191.1, setAside: 191.1, owed: 841.1 }));
  it('is blank when nothing is set aside, as YNAB leaves it', () => {
    expect(cardPayment(viewOf({ available: 0 }), 'CARD')?.amount).toBe(0);
    expect(cardPayment(viewOf({ available: null }), 'CARD')?.amount).toBe(0);
    expect(cardPayment(viewOf({ available: -20 }), 'CARD')?.amount).toBe(0);
  });
  it('is never more than the card owes', () => {
    expect(cardPayment(viewOf({ available: 900 }), 'CARD')?.amount).toBe(841.1);
    expect(cardPayment(viewOf({ balance: 30 }), 'CARD')).toMatchObject({ amount: 0, owed: 0 });
  });
  it('is what the card owes where there is no payment category', () => {
    expect(cardPayment(viewOf({ rules: 'ynab4', available: -841.1 }), 'CARD')).toMatchObject({
      amount: 841.1,
      setAside: null,
    });
    expect(cardPayment(viewOf({ card: { onBudget: false } }), 'CARD')).toMatchObject({ amount: 841.1, setAside: null });
  });
  it('is offered for cards only', () => {
    expect(cardPayment(viewOf(), 'CHK')).toBeNull();
    expect(cardPayment(viewOf(), 'gone')).toBeNull();
  });
});

describe('the paying account and what is scheduled', () => {
  const due = { accountId: 'CHK', transferAccountId: 'CARD', amount: -150, date: '2026-12-28' };
  it('is the last payment’s, else the scheduled one’s, else left to pick', () => {
    expect(cardPayment(viewOf({ card: { paidFrom: 'SAV' }, scheduled: [due] }), 'CARD')?.from).toBe('SAV');
    expect(cardPayment(viewOf({ scheduled: [due] }), 'CARD')?.from).toBe('CHK');
    expect(cardPayment(viewOf(), 'CARD')?.from).toBeNull();
  });
  it('finds a payment scheduled on either account, not money out of the card', () => {
    expect(cardPayment(viewOf({ scheduled: [due] }), 'CARD')?.scheduled).toEqual({ date: '2026-12-28', amount: 150 });
    expect(
      cardPayment(
        viewOf({ scheduled: [{ ...due, accountId: 'CARD', transferAccountId: 'CHK', amount: 150 }] }),
        'CARD',
      ),
    ).toMatchObject({ from: 'CHK', scheduled: { amount: 150 } });
    expect(
      cardPayment(
        viewOf({
          scheduled: [
            { ...due, amount: 150 },
            { ...due, accountId: 'CARD', transferAccountId: null, amount: 9 },
          ],
        }),
        'CARD',
      )?.scheduled,
    ).toBeNull();
  });
});

it('says the one thing to know about the amount', () => {
  const p = cardPayment(viewOf(), 'CARD');
  if (!p) throw new Error('no payment');
  const words = { digits: 2, format: (n: number) => `$${n.toFixed(2)}`, longDate: (d: string) => d };
  const scheduled = { date: '2026-12-28', amount: 150 };
  expect(paymentNote(p, 191.1, words)).toBe('');
  expect(paymentNote(p, null, words)).toBe('');
  expect(paymentNote({ ...p, scheduled }, 191.1, words)).toBe(
    'A payment of $150.00 is already scheduled for 2026-12-28.',
  );
  expect(paymentNote({ ...p, scheduled }, 200, words)).toContain('$8.90 more than you set aside');
  expect(paymentNote({ ...p, setAside: -20 }, 5, words)).toContain('$5.00 more than you set aside');
  expect(paymentNote({ ...p, setAside: 900 }, 900, words)).toBe('$58.90 more than the card owes.');
  expect(paymentNote({ ...p, setAside: null }, 841.1, words)).toBe('');
  expect(paymentNote({ ...p, setAside: null }, 850, words)).toBe('$8.90 more than the card owes.');
});

it('a payment category belongs to its card, on nYNAB’s rules only', () => {
  expect(cardOfPayment(viewOf(), 'Category/PreYNABDebt/CARD')).toBe('CARD');
  expect(cardOfPayment(viewOf(), 'Category/PreYNABDebt/CHK')).toBeNull();
  expect(cardOfPayment(viewOf({ rules: 'ynab4' }), 'Category/PreYNABDebt/CARD')).toBeNull();
});

it('a payment asked for elsewhere starts once, on that card’s register only', () => {
  askPayment('CARD');
  expect(takePayment('CARD')).toBe(true);
  expect(takePayment('CARD')).toBe(false);
  askPayment('CARD');
  expect(takePayment('all')).toBe(false);
  expect(takePayment('CARD')).toBe(false);
});

describe('in a real budget (the example plan)', () => {
  let budget: ReturnType<typeof createBudget>;
  const view = () => budget.view() as BudgetView;
  const cards = () => view().accounts.filter((a) => cardPayment(view(), a.id));
  beforeAll(async () => {
    const store = new MemoryIO();
    const io = new ValidatingIO(store, {
      shapes: null,
      unverified: 'collect',
      may: { create: true, rules: true, targets: true, loans: true },
    });
    const origin = new Origin(store);
    origin.now = new Date(2026, 10, 21, 12).getTime();
    budget = createBudget(origin.tab(io));
    const plan = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
    await budget.open(
      await budget.importBudget(
        importSource({
          name: 'Example',
          budget: plan,
          formats: { currencyLocale: 'en_US', dateLocale: 'en_US' },
          rules: 'nynab',
        }),
      ),
    );
  });

  it('both views make the same transfer; it pays the card, empties the category by as much and is remembered', () => {
    // One that owes more than both payments: money on an overpaid card is cash, which reaches Ready to Assign.
    const card = cards().find((a) => a.balance < -30) as Account;
    const from = view().accounts.find((a) => a.type === 'Checking') as Account;
    const p = {
      ...(cardPayment(view(), card.id) as NonNullable<ReturnType<typeof cardPayment>>),
      from: from.id,
      amount: 12.34,
    };
    const form = paymentForm(initialForm(null, from.id, view().today), p);
    expect(isPayment(form, p)).toBe(true);
    expect(form.padOpen).toBe(false);
    const phone = deriveEntry(form, view());
    expect(phone).toMatchObject({ valid: true, needsCategory: false });
    const desktop = addChange(paymentRow(p, view().today, view().currency), view());
    expect(desktop?.uncategorized).toBe(false);
    expect(desktop?.change).toMatchObject({ add: { accountId: card.id, transferAccountId: from.id, amount: 12.34 } });
    if (!phone.draft) throw new Error('no draft');

    const available = () =>
      view().months.find((m) => m.month === '2026-11')?.categories[`Category/PreYNABDebt/${card.id}`]?.[2] ?? 0;
    const tbb = () => view().months.find((m) => m.month === '2026-11')?.availableToBudget;
    for (const change of [saveTransaction(phone.draft), desktop?.change]) {
      const before = {
        card: view().accounts.find((a) => a.id === card.id)?.balance ?? 0,
        available: available(),
        tbb: tbb(),
      };
      if (!change || !budget.change(change).saved) throw new Error('not saved');
      expect(view().accounts.find((a) => a.id === card.id)?.balance).toBeCloseTo(before.card + 12.34, 6);
      expect(available()).toBeCloseTo(before.available - 12.34, 6);
      expect(tbb()).toBeCloseTo(before.tbb ?? 0, 6);
    }
    expect(view().accounts.find((a) => a.id === card.id)?.paidFrom).toBe(from.id);
  });

  it('with no account to go by, neither view can save until one is picked', () => {
    const p = {
      ...(cardPayment(view(), cards()[0].id) as NonNullable<ReturnType<typeof cardPayment>>),
      from: null,
      amount: 5,
    };
    expect(deriveEntry(paymentForm(initialForm(null, 'x', view().today), p), view()).valid).toBe(false);
    expect(rowProblem(paymentRow(p, view().today, view().currency), view())).toBeNull();
    expect(paymentRow(p, view().today, view().currency).payee).toBeNull();
  });
});
