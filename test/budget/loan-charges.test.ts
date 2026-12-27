// The interest and escrow offered for a loan's payments (core/loans.ts missingCharges, budget/plan/loans.ts). The amounts are
// checked against YNAB's own balances: the DD Eval plan's loans, whose charges YNAB counts and its export leaves out.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import type { Account } from '../../src/engine/budget/model';
import type { BudgetView } from '../../src/engine/budget/session';
import { freshLoanOffers, loanCharge, loanOffers, stillOffered } from '../../src/engine/budget/plan';
import { type LoanRow, type LoanTerms, missingCharges } from '../../src/engine/core/loans';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TERMS: LoanTerms = {
  kind: 'mortgage',
  rates: { '2026-01-01': 6 },
  payments: { '2026-01-01': 1000 },
  escrow: { '2026-01-01': 200 },
};
const row = (id: string, date: string, amount: number, kind: LoanRow['kind'] = 'payment'): LoanRow => ({
  id,
  date,
  amount,
  kind,
});
const START = row('start', '2025-12-01', -100_000_00, 'other');
/** What is missing, with what is owed worked out from the rows. */
const missing = (rows: LoanRow[], terms = TERMS, today = '2026-12-31', more = false) =>
  missingCharges(terms, rows, -rows.reduce((n, r) => n + r.amount, 0), today, 2, more).map((m) => [
    m.payment,
    m.amount,
  ]);

describe('missingCharges', () => {
  it('charges a twelfth of the rate on what is owed before the payment, and the escrow', () => {
    expect(missing([START, row('jan', '2026-01-05', 1000_00)])).toEqual([['jan', 700_00]]);
    // Whatever came after the payment doesn't count, in any order.
    expect(missing([row('later', '2026-01-20', -5_000_00, 'other'), row('jan', '2026-01-05', 1000_00), START])).toEqual(
      [['jan', 700_00]],
    );
  });

  it('never charges more than the payment, as YNAB', () => {
    expect(missing([START, row('jan', '2026-01-05', 600_00)])).toEqual([['jan', 600_00]]);
  });

  it('charges a month once: a second payment takes only what the first was too small for', () => {
    expect(missing([START, row('a', '2026-01-05', 1000_00), row('b', '2026-01-20', 500_00)])).toEqual([['a', 700_00]]);
    expect(missing([START, row('a', '2026-01-05', 500_00), row('b', '2026-01-20', 500_00)])).toEqual([
      ['a', 500_00],
      ['b', 200_00],
    ]);
  });

  it('offers what is left of the month after the first payment’s charge is in', () => {
    expect(
      missing([
        START,
        row('a', '2026-01-05', 500_00),
        row('c', '2026-01-05', -500_00, 'charge'),
        row('b', '2026-01-20', 500_00),
      ]),
    ).toEqual([['b', 200_00]]);
  });

  it('asks nothing once a charge is recorded, on the day or near it', () => {
    for (const day of ['2026-02-05', '2026-01-31', '2026-02-09']) {
      const rows = [
        START,
        row('jan', '2026-01-05', 1000_00),
        row('c1', '2026-01-05', -700_00, 'charge'),
        row('feb', '2026-02-05', 1000_00),
        row('c2', day, -650_00, 'charge'),
      ];
      expect(missing(rows), day).toEqual([]);
    }
  });

  it('takes every payment up to the last charge as settled, and offers the ones after', () => {
    const rows = [
      START,
      row('jan', '2026-01-05', 1000_00),
      row('feb', '2026-02-05', 1000_00),
      row('all', '2026-02-05', -1400_00, 'charge'),
      row('mar', '2026-03-05', 1000_00),
    ];
    expect(missing(rows).map(([p]) => p)).toEqual(['mar']);
  });

  it('asks nothing before the terms took effect, for a day still to come, or with nothing owed', () => {
    expect(missing([START, row('old', '2025-12-20', 1000_00)])).toEqual([]);
    expect(missing([START, row('jan', '2026-01-05', 1000_00)], TERMS, '2026-01-04')).toEqual([]);
    expect(missing([row('start', '2025-12-01', 50_00, 'other'), row('jan', '2026-01-05', 1000_00)])).toEqual([]);
    expect(missing([START, row('jan', '2026-01-05', 1000_00)], { ...TERMS, rates: {}, escrow: {} })).toEqual([]);
  });

  it('skips the oldest month when older rows are left out', () => {
    expect(
      missing(
        [START, row('dec', '2025-12-05', 1000_00), row('jan', '2026-01-05', 1000_00)],
        TERMS,
        '2026-12-31',
        true,
      ).map(([p]) => p),
    ).toEqual(['jan']);
    expect(missing([row('jan', '2026-01-05', 1000_00), START].slice(0, 1), TERMS, '2026-12-31', true)).toEqual([]);
  });
});

async function evalPlan() {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true, payees: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 22, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const plan = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
  await budget.open(await budget.importBudget(importSource({ name: 'Eval', budget: plan, formats: FORMATS })));
  const view = () => budget.view();
  const account = (name: string): Account => {
    const a = view().accounts.find((x) => x.name === name);
    if (!a) throw new Error(`no account ${name}`);
    return a;
  };
  const offers = (name: string) => loanOffers(account(name), view().loans[account(name).id], view().today, 2);
  return { origin, budget, view, account, offers };
}

describe('on the budgets the screens use', () => {
  it('works out the charge YNAB made: taken out, each loan’s last one is offered at YNAB’s own amount, to the cent it rounds by', async () => {
    const { budget, account, offers } = await evalPlan();
    for (const [name, amount] of [
      ['Home Mortgage', 1850],
      ['Auto Loan', 81.57],
      ['Student Loan', 71.48],
    ] as const) {
      expect(offers(name), name).toEqual([]);
      const last = account(name).transactions.find((t) => t.payee === 'Interest');
      budget.opened().change({ remove: String(last?.id) });
      // YNAB's total for the two smaller loans is a cent over the rounded charges; the import puts that cent on the last one.
      const [offer, ...rest] = offers(name);
      expect(rest, name).toEqual([]);
      expect(Math.abs(offer.amount - amount), name).toBeLessThan(0.0101);
    }
  });

  it('adds the charge on the loan alone, under the same payee, and stops asking; Undo asks again', async () => {
    const { budget, view, account, offers } = await evalPlan();
    const last = account('Home Mortgage').transactions.find((t) => t.payee === 'Interest');
    const balance = account('Home Mortgage').balance;
    const months = JSON.stringify(view().months);
    budget.opened().change({ remove: String(last?.id) });
    const [offer] = offers('Home Mortgage');
    budget.opened().change(loanCharge(offer));
    expect(account('Home Mortgage').balance).toBe(balance);
    expect(account('Home Mortgage').transactions.find((t) => t.payee === 'Interest')).toMatchObject({
      payeeId: last?.payeeId,
      date: '2026-12-01',
      amount: -1850,
      memo: 'Interest and escrow',
      cleared: true,
      categoryId: null,
    });
    expect(JSON.stringify(view().months)).toBe(months);
    expect(stillOffered(view(), offer)).toBe(false);
    budget.opened().undoOrRedo(view().history[0].id);
    expect(stillOffered(view(), offer)).toBe(true);
    await budget.sync();
    expect(view().status.problem).toBeNull();
  });

  it('offers a new payment once, for a toast, and leaves a split’s transfer line alone', async () => {
    const { budget, view, account, offers } = await evalPlan();
    const first = freshLoanOffers(view(), null);
    expect(first.offers).toEqual([]);
    const loan = account('Auto Loan').id;
    const from = view().accounts.find((a) => a.onBudget && a.type === 'Checking') as Account;
    const draft = {
      accountId: from.id,
      transferAccountId: null,
      date: '2026-12-22',
      amount: -410,
      payee: null,
      categoryId: null,
      memo: '',
      cleared: false,
      flag: null,
    };
    budget.opened().change({
      add: {
        ...draft,
        lines: [
          { id: null, categoryId: null, amount: -330, memo: '', transferAccountId: loan },
          { id: null, categoryId: view().categories.find((c) => !c.income)?.id ?? null, amount: -80, memo: 'interest' },
        ],
      },
    });
    expect(offers('Auto Loan')).toEqual([]);
    const mortgage = account('Home Mortgage').id;
    const old = account('Home Mortgage').transactions.find((t) => t.date === '2026-12-01' && t.transferAccountId);
    const charge = account('Home Mortgage').transactions.find((t) => t.payee === 'Interest');
    budget.opened().change({ remove: String(charge?.id) });
    budget.opened().change({ remove: String(old?.id) });
    const seen = freshLoanOffers(view(), first.seen);
    expect(seen.offers).toEqual([]);
    budget.opened().change({ add: { ...draft, amount: -1850, transferAccountId: mortgage } });
    const fresh = freshLoanOffers(view(), seen.seen);
    expect(fresh.offers).toMatchObject([{ accountName: 'Home Mortgage', amount: 1850, escrow: true, cleared: false }]);
    expect(freshLoanOffers(view(), fresh.seen).offers).toEqual([]);
  });

  it('offers the interest of a scheduled payment once it comes due and is entered', async () => {
    const { origin, budget, view, account } = await evalPlan();
    await budget.sync();
    const before = freshLoanOffers(view(), null);
    origin.now = new Date(2027, 0, 15, 12).getTime();
    await budget.sync();
    const { offers } = freshLoanOffers(view(), before.seen);
    // January 15: a twelfth of 7.4% on the $12,898.30 YNAB has it owing.
    expect(offers.filter((o) => o.accountName === 'Auto Loan')).toMatchObject([{ date: '2027-01-15', amount: 79.54 }]);
    expect(account('Auto Loan').balance).toBe(-12488.3);
  });

  it('offers nothing before the budget is read', () => {
    expect(freshLoanOffers({ loaded: false } as BudgetView, null)).toEqual({ offers: [], seen: null });
  });
});
