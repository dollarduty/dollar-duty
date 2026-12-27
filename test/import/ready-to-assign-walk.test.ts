// YNAB's Ready to Assign walked to the imported budget's Available to Budget (src/engine/import/nynab.ts, report.walks):
// every rupee of the difference on a line that names its cause, worked out from YNAB's own figures, so a person who
// moved from YNAB can see why the headline differs. The lines are never the leftover difference, so they can fail to
// add up, and an import whose own figures don't add up to its accounts' money is refused.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nynabToBudget, parseNynab } from '../../src/engine/import';
import { budget } from './household';
import { cardMonths } from './card-months';

const FORMATS = { currencyLocale: 'hi_IN', dateLocale: 'hi_IN' };
const TODAY = '2026-11-20';
const total = (w: { source: number; lines: { amount: number }[] }) => w.lines.reduce((n, l) => n + l.amount, w.source);

describe('Ready to Assign walked to Available to Budget', () => {
  const { report } = nynabToBudget(cardMonths(), FORMATS, TODAY);

  it('walks this month and the next, and the import goes ahead', () => {
    expect(report.problems).toEqual([]);
    expect(report.walks.map((w) => [w.month, w.source, w.ours])).toEqual([
      ['2026-11', 7000, 7500],
      ['2026-12', 500, 6900],
    ]);
  });

  it('names each cause of November’s difference, and they add up to it', () => {
    const [nov] = report.walks;
    expect(nov.lines).toEqual([
      { kind: 'card-payments', amount: -6500 },
      { kind: 'pre-ynab-debt', amount: 8450 },
      { kind: 'later-months', amount: 500 },
      // The card owes 2,050; YNAB counts November's 100 of credit overspending in Fuel, not here.
      { kind: 'card-debt', amount: -1950 },
    ]);
    expect(total(nov)).toBe(nov.ours);
  });

  it('in December, once the payment category is spent, only the card’s debt is counted differently', () => {
    const [, dec] = report.walks;
    expect(dec.lines).toEqual([
      { kind: 'pre-ynab-debt', amount: 8450 },
      { kind: 'card-debt', amount: -2050 },
    ]);
    expect(total(dec)).toBe(dec.ours);
  });

  it('shows a category whose money differs, by name, and still adds up', () => {
    const src = cardMonths();
    // YNAB says Fuel holds 50 more than its transactions give: the walk shows it rather than hiding it in the card's line.
    src.months[1].categories[3].balance += 50000;
    src.months[1].to_be_budgeted -= 50000;
    const dec = nynabToBudget(src, FORMATS, TODAY).report.walks[1];
    expect(dec.lines).toContainEqual({ kind: 'category', name: 'Needs: Fuel', amount: 50 });
    expect(total(dec)).toBe(dec.ours);
  });

  it('calls a difference with no debt account to explain it a gap in YNAB’s figures, not card debt', () => {
    const src = cardMonths();
    src.accounts = src.accounts.filter((a) => a.id !== 'card');
    src.transactions = [src.transactions[0]];
    src.accounts[0] = { ...src.accounts[0], cleared_balance: 10000000, balance: 10000000 };
    src.months = [{ month: '2026-11-01', to_be_budgeted: 9990000, categories: [] }];
    const [nov] = nynabToBudget(src, FORMATS, TODAY).report.walks;
    expect(nov.lines).toEqual([{ kind: 'source-gap', amount: 10 }]);
    expect(total(nov)).toBe(nov.ours);
  });

  it('starts from what YNAB’s screen shows, not its API’s figure, which leaves out later months’ assignments', () => {
    const plan = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
    expect(plan.months.find((m) => m.month.startsWith('2026-12'))?.to_be_budgeted).toBe(4230520);
    const { report } = nynabToBudget(plan, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-12-22');
    expect(report.problems).toEqual([]);
    // YNAB's screen for December, seen on 2026-12-22: January's 3,938.00 and February's 200.00 are off.
    expect(report.walks.map((w) => [w.month, w.source])).toEqual([
      ['2026-12', 92.52],
      ['2027-01', 52.52],
    ]);
    // October and November have less left than later months have assigned: YNAB's screen stops at zero.
    expect(report.months.slice(0, 4).map((m) => [m.month, m.source])).toEqual([
      ['2026-09', 0],
      ['2026-10', 0],
      ['2026-11', 0],
      ['2026-12', 92.52],
    ]);
    for (const w of report.walks) expect(total(w)).toBeCloseTo(w.ours, 9);
  });

  it('every walk of the household budget adds up too', () => {
    const { report } = nynabToBudget(budget(), { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-02-15');
    expect(report.problems).toEqual([]);
    for (const w of report.walks) expect(total(w)).toBeCloseTo(w.ours, 9);
  });
});
