// New YNAB's loans and line of credit on import. Its API counts a loan's interest and escrow in the balance but exports no
// transaction for them, so the import makes them; the balances and month figures here are YNAB's own (the DD Eval plan).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { summaryLines } from '../../src/engine/budget/plan/summary';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import { loanCharges } from '../../src/engine/import/nynab-loans';
import type { NynabAccount, NynabTransaction } from '../../src/engine/core/nynab-types';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));

describe('the DD Eval plan', () => {
  it.each(['ynab4', 'nynab'] as const)('imports on %s rules with every account as YNAB has it', (rules) => {
    const { report } = nynabToBudget(plan(), FORMATS, '2026-12-22', rules);
    expect(report.problems).toEqual([]);
    expect(report.accounts.filter((a) => !a.ok)).toEqual([]);
  });

  it('matches every month’s Ready to Assign and category on nYNAB’s rules, a line of credit’s payment category too', () => {
    const { report } = nynabToBudget(plan(), FORMATS, '2026-12-22', 'nynab');
    expect([report.months, report.categories]).toEqual([[], []]);
    expect(report.dropped.join(' ')).not.toContain('credit card payment');
  });

  it('shows Ready to Assign as YNAB’s screen does: later months take what a month has left and no more', () => {
    const made = nynabToBudget(plan(), FORMATS, '2026-12-22', 'nynab');
    const view = readBudget(made.entities, undefined, {}, '2026-12', 'nynab');
    const of = (month: string) => {
      const m = view.months.find((x) => x.month === month);
      if (!m) throw new Error(`no ${month}`);
      expect(summaryLines(m, view.currency).reduce((n, l) => n + l.amount, 0)).toBeCloseTo(m.availableToBudget, 6);
      return [m.assignedLater, m.availableToBudget];
    };
    // YNAB's Ready to Assign Breakdown for November: "Assigned in Future -7,231.00", though later months have 10,556.00.
    expect(of('2026-11')).toEqual([7231, 0]);
    expect(of('2026-10')).toEqual([8404, 0]);
    expect(of('2026-12')).toEqual([4138, 92.52]);
  });

  it('charges each loan as each payment came in', () => {
    const made = nynabToBudget(plan(), FORMATS, '2026-12-22', 'nynab');
    const all = [...made.entities.values()];
    const interest = all.find((e) => e.entityType === 'payee' && e.name === 'Interest')?.entityId;
    const of = (name: string) => {
      const id = all.find((e) => e.accountName === name)?.entityId;
      return all
        .filter((e) => e.entityType === 'transaction' && e.accountId === id && e.payeeId === interest)
        .map((e) => [e.date, e.amount])
        .sort();
    };
    expect(of('Home Mortgage')).toEqual(['09', '10', '11', '12'].map((m) => [`2026-${m}-01`, -1850]));
    expect(of('Auto Loan')).toEqual([
      ['2026-09-15', -87.57],
      ['2026-10-15', -85.58],
      ['2026-11-15', -83.58],
      ['2026-12-15', -81.57],
    ]);
    expect(of('Student Loan')).toEqual([
      ['2026-09-20', -73.6],
      ['2026-10-20', -72.89],
      ['2026-11-20', -72.19],
      ['2026-12-20', -71.48],
    ]);
  });

  it('is still refused when a loan is out some way interest can’t explain', () => {
    const src = plan();
    const loan = src.accounts.find((a) => a.name === 'Auto Loan') as NynabAccount;
    loan.cleared_balance = loan.balance = -1_000_000;
    expect(nynabToBudget(src, FORMATS, '2026-12-22', 'nynab').report.problems.join(' ')).toContain('Auto Loan');
  });
});

describe('loanCharges', () => {
  const account = (cleared: number, uncleared = 0, more: Partial<NynabAccount> = {}): NynabAccount => ({
    id: 'L',
    name: 'Loan',
    type: 'personalLoan',
    on_budget: false,
    closed: false,
    balance: cleared + uncleared,
    cleared_balance: cleared,
    uncleared_balance: uncleared,
    debt_interest_rates: { '2026-01-01': 12000 },
    deleted: false,
    ...more,
  });
  const tx = (
    id: string,
    date: string,
    amount: number,
    cleared: NynabTransaction['cleared'] = 'cleared',
  ): NynabTransaction => ({
    id,
    date,
    amount,
    cleared,
    approved: true,
    account_id: 'L',
    transfer_account_id: amount > 0 ? 'CHK' : null,
    deleted: false,
  });
  const own = [
    tx('a', '2026-01-01', -1_000_000),
    tx('b', '2026-02-01', 100_000),
    tx('c', '2026-03-01', 100_000, 'uncleared'),
  ];
  const shown = (ts: NynabTransaction[]) => ts.map((t) => [t.date, t.amount, t.cleared]);

  it('clears a charge as its payment is', () => {
    // 1% of $1,000.00, then of $910.00.
    expect(shown(loanCharges(account(-910_000, 90_900), own, 100))).toEqual([
      ['2026-02-01', -10_000, 'cleared'],
      ['2026-03-01', -9_100, 'uncleared'],
    ]);
  });

  it('makes one charge for the whole when the terms don’t explain it', () => {
    expect(shown(loanCharges(account(-950_000, 100_000), own, 100))).toEqual([['2026-03-01', -50_000, 'cleared']]);
  });

  it('makes none when the balance adds up, is under what was owed, or the account has no terms or is no loan', () => {
    expect(loanCharges(account(-900_000, 100_000), own, 100)).toEqual([]);
    expect(loanCharges(account(-800_000, 100_000), own, 100)).toEqual([]);
    expect(loanCharges(account(-950_000, 100_000, { debt_interest_rates: {} }), own, 100)).toEqual([]);
    expect(loanCharges(account(-950_000, 100_000, { type: 'checking' }), own, 100)).toEqual([]);
  });
});
