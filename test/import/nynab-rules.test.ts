// A budget on new YNAB's rules (src/engine/core/math-nynab.ts) comes out with the numbers new YNAB itself gives: every
// month's Ready to Assign and every category's balance, card payment categories included, against YNAB's API figures for
// its example plan with the cases T01–T24 and E1–E8 added (test/fixtures/nynab/example-plan.json).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeBudget } from '../../src/engine/core/math';
import { preYnabDebtCategoryId } from '../../src/engine/core/schema';
import { summaryLines } from '../../src/engine/budget/plan/summary';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-11-21';
const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, FORMATS, TODAY, 'nynab');
const numbers = computeBudget(made.entities.values(), 2, '2027-01', 'nynab');
const month = (m: string) => {
  const found = numbers.months.find((x) => x.month === m);
  if (!found) throw new Error(`no ${m}`);
  return found;
};
const idOf = (name: string) => {
  const e = [...made.entities.values()].find((x) => x.entityType === 'category' && !x.isTombstone && x.name === name);
  if (!e) throw new Error(`no category ${name}`);
  return e.entityId;
};
const cardId = (name: string) => {
  const e = [...made.entities.values()].find((x) => x.entityType === 'account' && x.accountName === name);
  if (!e) throw new Error(`no account ${name}`);
  return e.entityId;
};
const balance = (m: string, id: string) => (month(m).categories.get(id)?.balance ?? 0) / 100;
const visa = () => preYnabDebtCategoryId(cardId('Visa Credit Card'));
const testCard = () => preYnabDebtCategoryId(cardId('Test Card'));
const card = (n: string) => preYnabDebtCategoryId(cardId(`DD ${n} card`));

describe('a budget on nYNAB’s rules', () => {
  it('matches YNAB’s Ready to Assign and every category’s balance, every month', () => {
    expect(made.report.problems).toEqual([]);
    expect(made.report.months).toEqual([]);
    expect(made.report.categories).toEqual([]);
    expect(made.report.ok).toBe(true);
    // The check covered the card payment categories too.
    expect(
      source.months?.flatMap((m) => m.categories).some((k) => k.name === 'Visa Credit Card' && k.balance !== 0),
    ).toBe(true);
  });

  it('makes no group of YNAB’s own empty Hidden Categories; the hidden categories go in YNAB4’s', () => {
    const masters = [...made.entities.values()]
      .filter((e) => e.entityType === 'masterCategory' && !e.isTombstone)
      .map((e) => e.name);
    expect(masters.filter((n) => String(n).startsWith('Hidden Categories'))).toEqual(['Hidden Categories']);
    const hidden = [...made.entities.values()].filter(
      (e) => e.entityType === 'category' && !e.isTombstone && e.masterCategoryId === 'MasterCategory/__Hidden__',
    );
    expect(hidden.length).toBe(2);
  });

  it('lists the groups and the card payment categories in YNAB’s order', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
    expect(view.groups.map((g) => g.name)).toEqual([
      'Family',
      'DD Targets',
      'DD Tests',
      'Credit Card Payments',
      'Bills',
      'Needs',
      'Wants',
    ]);
    expect(view.groups.find((g) => g.debt)?.categories.map((c) => c.name)).toEqual([
      'DD E8 card',
      'DD E7 card',
      'DD E6 card',
      'DD E5 card',
      'DD E4 card',
      'DD E3 card',
      'DD E1 card',
      'Test Card',
      'Visa Credit Card',
    ]);
  });

  it('counts the same budget differently on YNAB4’s rules', () => {
    const ynab4 = nynabToBudget(source, FORMATS, TODAY);
    expect(ynab4.report.months.length).toBeGreaterThan(0);
  });

  it('resets credit overspending without taking it from Ready to Assign (T01)', () => {
    expect(balance('2026-10', idOf('T01-credit-only'))).toBe(-50);
    expect(month('2026-10').categories.get(idOf('T01-credit-only'))?.creditOverspent).toBe(5000);
    expect(balance('2026-11', idOf('T01-credit-only'))).toBe(0);
    // October's only cash overspending is E4's payment category (a payment with nothing assigned to it).
    expect(month('2026-10').totalCarriedOverspending).toBe(-5000);
  });

  it('funds card spending with what the category holds after its cash, whatever the dates (T02–T04)', () => {
    expect(month('2026-10').categories.get(idOf('T02-partial'))?.cardFunded).toBe(3000);
    expect(month('2026-10').categories.get(idOf('T03-cash-then-card'))?.cardFunded).toBe(2000);
    expect(month('2026-10').categories.get(idOf('T04-card-then-cash'))?.cardFunded).toBe(2000);
    // 30 + 20 + 20 funded, the 25 refund taken back (T05).
    expect(balance('2026-10', visa())).toBe(45);
  });

  it('pays a card from its payment category, from cash or from another card (T12, T15)', () => {
    // Test Card: 30 funded, 600 paid. Visa: funded 219.99 + 34.50 + 210 (a split) + 100 (T11) + 50 (T14a) + 45 (T18) +
    // 10 (T20, after Test Card's cash) + 10 (T22), less a 60 refund (T19); 400 paid from Checking and 100 arrived from
    // Test Card while Test Card held money.
    expect(balance('2026-11', testCard())).toBe(-570);
    expect(month('2026-11').categories.get(visa())?.cardFunded).toBe(
      21999 + 3450 + 21000 + 10000 + 5000 + 4500 + 1000 + 1000 - 6000,
    );
    expect(balance('2026-11', visa())).toBe(45 + 399.5 + 619.49 - 400 - 100);
  });

  it('takes a payment category below zero from next month’s Ready to Assign, as cash overspending (T12)', () => {
    expect(balance('2026-12', testCard())).toBe(0);
    // Test Card −570, and the E cards' payment categories: E1 −30, E5 −50, E6 −20, E7 −30, E8 −30.
    expect(month('2026-11').totalCarriedOverspending).toBe(-73000);
    expect(month('2026-12').available).toBe(month('2026-11').available - 73000 - month('2026-12').totalBudgeted);
  });

  it('keeps a card’s starting debt and an inflow to Ready to Assign on a card out of Ready to Assign (T09, T12)', () => {
    // The 10.00 cashback on Visa in October and Test Card's 500.00 debt don't reach Ready to Assign (E4's 50.00 on its
    // card does: see below).
    expect(month('2026-10').available / 100).toBe(8124.97);
    expect(month('2026-11').available / 100).toBe(18942.84);
  });

  it('gives what later months have assigned, which YNAB’s screen takes from Ready to Assign (T10)', () => {
    expect(month('2026-11').laterAssigned).toBe(75000);
    expect((month('2026-11').available - (month('2026-11').laterAssigned ?? 0)) / 100).toBe(18192.84);
  });

  it('spends money a card holds as cash, by the card’s running balance in date order (T20, E1–E8)', () => {
    // Test Card held 470 on 11-13 (its 500 starting debt is dated 11-21), so T20's 30 on it was cash: T20's 40 funds 10
    // of Visa's 30.
    expect(month('2026-11').categories.get(idOf('T20-two-cards'))?.cardFunded).toBe(1000);
    // E1: 100 unfunded, then a 50 payment; the card still owes 50, so the next 20 is funded though the payment category
    // is below zero.
    expect(balance('2026-11', card('E1'))).toBe(-30);
    // E3: 100 assigned, 50 paid: the card holds 50, so the 20 spent is cash and not funded.
    expect(balance('2026-11', card('E3'))).toBe(50);
    // E4: paid 50 in October, spent 20 in November: the card still held the money across the month's end.
    expect(balance('2026-10', card('E4'))).toBe(-50);
    expect(balance('2026-11', card('E4'))).toBe(0);
    // E5: a cash advance out of money the card holds moves no payment money.
    expect(balance('2026-11', card('E5'))).toBe(-50);
    // E6: holds 50, spends 80: 50 is cash, 30 is funded.
    expect(balance('2026-11', card('E6'))).toBe(-20);
    // E7, E8: a payment and a purchase on the same day: the purchase comes first, whichever was entered first.
    expect(balance('2026-11', card('E7'))).toBe(-30);
    expect(balance('2026-11', card('E8'))).toBe(-30);
  });

  it('counts money a card holds at the month’s end in Ready to Assign (E3–E8)', () => {
    // Ready to Assign = the non-card accounts' money + what cards hold − what categories hold (credit overspending as 0).
    const accounts = new Map(
      [...made.entities.values()].filter((e) => e.entityType === 'account').map((a) => [a.entityId, a]),
    );
    const cash = [...made.entities.values()]
      .filter((t) => t.entityType === 'transaction' && !t.isTombstone && String(t.date) <= '2026-11-30')
      .filter(
        (t) =>
          accounts.get(String(t.accountId))?.onBudget &&
          accounts.get(String(t.accountId))?.accountType !== 'CreditCard',
      )
      .reduce((n, t) => n + Math.round(Number(t.amount) * 100), 0);
    const nov = month('2026-11');
    const credit = [...nov.categories.values()].reduce((n, c) => n + (c.creditOverspent ?? 0), 0);
    // November's cards hold E3 30, E4 30, E5 20, E7 30, E8 30.
    expect(nov.available - cash + nov.totalCategoryBalance + credit).toBe(14000);
  });

  it('keeps a hidden category’s money, and a deleted one’s in the category YNAB moved it to (T22–T24)', () => {
    const hidden = [...made.entities.values()].find(
      (x) => x.entityType === 'category' && !x.isTombstone && String(x.name).includes('T22-hidden'),
    );
    expect(hidden).toBeDefined();
    expect(balance('2026-11', String(hidden?.entityId))).toBe(15);
    expect(balance('2026-11', idOf('T24-receiver'))).toBe(15);
    expect(() => idOf('T23-deleted')).toThrow();
  });

  it('counts uncategorized card spending and a refund into an empty category (T16, T19)', () => {
    expect(balance('2026-11', 'Category/__Uncategorized__')).toBe(-35);
    expect(balance('2026-11', idOf('T19-refund-over'))).toBe(60);
  });

  it('makes a payment category for every card, as desktop makes a Pre-YNAB Debt category', () => {
    for (const id of [visa(), testCard()]) {
      const e = made.entities.get(id);
      expect(e?.entityType).toBe('category');
      expect(e?.isTombstone).toBe(false);
    }
  });

  it('shows YNAB’s figures on the Budget screen, and its month lines still add up', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
    expect(view.rules).toBe('nynab');
    const nov = view.months.find((m) => m.month === '2026-11');
    // YNAB's screen in November: Ready to Assign after later months' 750.00 (December 650.00, January 100.00).
    expect(nov?.availableToBudget).toBe(18192.84);
    expect(nov?.assignedLater).toBe(750);
    if (!nov) throw new Error('no November');
    expect(Math.round(summaryLines(nov, view.currency).reduce((n, l) => n + l.amount, 0) * 100) / 100).toBe(
      nov.availableToBudget,
    );
    expect(nov.categories[idOf('T14b-split-over')]).toEqual([0, -40, -40, 'credit']);
    expect(nov.categories[testCard()][3]).toBe('cash');
  });

  it('breaks Ready to Assign down as YNAB does, line for line', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
    const nov = view.months.find((m) => m.month === '2026-11');
    if (!nov) throw new Error('no November');
    // YNAB's Ready to Assign Breakdown for November. Its screen puts 440.00 of card-side inflows on its inflow line
    // (16,697.50, its API's month income) and takes them back on its debt line (830.00); here income is what came into
    // the cash accounts, and the two lines add to the same 17,527.50.
    expect(summaryLines(nov, view.currency).map((l) => [l.label, Math.round(l.amount * 100) / 100])).toEqual([
      ['Left over from Oct', 8124.97],
      ['Income for Nov', 17137.5],
      ['Inflow from debt accounts', 390],
      ['Cash overspending in Oct', -50],
      ['Assigned in Nov', -6659.63],
      ['Assigned in Future Months', -750],
    ]);
  });

  it('calls income what YNAB calls it: Ready to Assign, in the picker and the register', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
    expect(view.categories.find((c) => c.income)).toMatchObject({ name: 'Ready to Assign', group: 'Inflow' });
    const paid = view.accounts.flatMap((a) => a.transactions).find((t) => t.amount === 3200);
    expect(paid?.category).toBe('Ready to Assign');
    // YNAB 4's rules keep YNAB 4's words, the month the income is for.
    const old = readBudget(made.entities, undefined, {}, '2026-11');
    expect(old.categories.find((c) => c.income)).toMatchObject({ name: 'Income for this month', group: 'Income' });
    expect(old.accounts.flatMap((a) => a.transactions).find((t) => t.amount === 3200)?.category).toMatch(
      /^Income for /,
    );
  });

  it('shows the same budget on YNAB4’s rules', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11');
    expect(view.rules).toBe('ynab4');
    expect(view.months.find((m) => m.month === '2026-11')?.assignedLater).toBeUndefined();
  });
});
