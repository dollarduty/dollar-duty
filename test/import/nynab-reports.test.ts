// The spending reports on new YNAB's rules, against YNAB's own Spending Breakdown for the same plan (YNAB's API export,
// test/fixtures/nynab/example-plan.json): a card's payment category holds what goes to the card, not spending, so a card's
// starting balance there is not November's spending. YNAB 4's rules keep desktop's reports, which count it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildReport, reportChoices } from '../../src/engine/budget/reports/reports';
import { defaultFilter } from '../../src/desktop/model/reports';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const TODAY = '2026-11-21';
const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, TODAY, 'nynab');
const november = { ...defaultFilter(reportChoices(made.entities, emptyLog(), TODAY)), from: '2026-11', to: '2026-11' };
const report = (rules: 'ynab4' | 'nynab') =>
  buildReport(made.entities, emptyLog(), 'spending-by-category', november, TODAY, rules);
const total = (rules: 'ynab4' | 'nynab') => report(rules).rows.find((r) => r.kind === 'total')?.total ?? 0;
const labels = (rules: 'ynab4' | 'nynab') =>
  report(rules).rows.flatMap((r) => [r.label, ...r.children.map((c) => c.label)]);

// The live plan's November is $4,380.80 in YNAB's Spending Breakdown and in this report on new YNAB's rules (checked
// side by side); this export is a little older, so the check here is the $500 the card's starting balance adds.
describe('Spending By Category on nYNAB’s rules', () => {
  it('leaves out the Test Card’s $500 starting balance: a payment category is not spending', () => {
    expect(Math.round((total('ynab4') - total('nynab')) * 100)).toBe(50000);
    expect(labels('nynab')).not.toContain('Test Card');
  });
  it('YNAB4’s rules still count the Pre-YNAB Debt category, as desktop does', () => {
    expect(labels('ynab4')).toContain('Test Card');
  });
});

describe('Income v. Expense on nYNAB’s rules', () => {
  const income = (rules: 'ynab4' | 'nynab') =>
    buildReport(made.entities, emptyLog(), 'income-expense', november, TODAY, rules)
      .rows.flatMap((r) => [r, ...r.children])
      .find((r) => r.label === 'Total Income')?.total;
  // YNAB's own: Acme Corp 6,400 + Opening deposit 100 − a 12.50 reconciliation adjustment. The starting balances
  // (Checking 2,500, Savings 8,000, Cash 150) are not income.
  it('is YNAB’s November income, $6,487.50: starting balances are not income', () => {
    expect(income('nynab')).toBe(6487.5);
  });
  it('YNAB4’s rules count them, as desktop does', () => {
    expect(income('ynab4')).toBe(6487.5 + 10650);
  });
});

describe('the months the reports open on', () => {
  it('on nYNAB’s rules, this year’s months with data up to this month, as Reflect opens: September to November here', () => {
    const c = reportChoices(made.entities, emptyLog(), TODAY, 'nynab');
    expect([c.from, c.to]).toEqual(['2026-09', '2026-11']);
  });
  it('on YNAB4’s rules, this year, as desktop opens', () => {
    const c = reportChoices(made.entities, emptyLog(), TODAY, 'ynab4');
    expect(c.from.slice(0, 4)).toBe('2026');
    expect(c.to >= '2026-11').toBe(true);
  });
});

describe('hidden categories on nYNAB’s rules', () => {
  const ie = (rules: 'ynab4' | 'nynab') =>
    buildReport(made.entities, emptyLog(), 'income-expense', november, TODAY, rules).rows;
  const all = (rules: 'ynab4' | 'nynab') => ie(rules).flatMap((r) => [r, ...r.children]);
  it('show under the group they were hidden from, by their own name, as nYNAB’s Income v. Expense lists them', () => {
    const tests = all('nynab').find((r) => r.label === 'DD Tests');
    expect(tests?.children.map((c) => c.label)).toContain('T22-hidden');
    expect(all('nynab').map((r) => r.label)).not.toContain('Hidden Categories');
  });
  it('the totals don’t change: Total Expenses differs only by the Test Card’s $500 starting balance', () => {
    const expenses = (rules: 'ynab4' | 'nynab') => all(rules).find((r) => r.label === 'Total Expenses')?.total ?? 0;
    expect(Math.round((expenses('nynab') - expenses('ynab4')) * 100)).toBe(50000);
  });
  it('YNAB4’s rules keep desktop’s Hidden Categories row', () => {
    expect(all('ynab4').map((r) => r.label)).toContain('Hidden Categories');
  });
});
