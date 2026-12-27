// What the tour after an nYNAB import says (src/engine/words/import-tour.ts): a step per cause of the difference
// between YNAB's Ready to Assign and Available to Budget, each pointing at what it explains, ending in what they add
// up to; and a remainder said plainly, never hidden.
import { describe, expect, it } from 'vitest';
import { nynabToBudget } from '../../src/engine/import';
import { importTourSteps, type TourText } from '../../src/engine/words/import-tour';
import { cardMonths } from '../import/card-months';

const monthName = (m: string) => ({ '2026-11': 'November 2026', '2026-12': 'December 2026' })[m] ?? m;
const isZero = (n: number) => Math.abs(n) < 0.005;
const read = (t: TourText) =>
  t.map((p) => (typeof p === 'string' ? p : `[${p.signed && p.amount > 0 ? '+' : ''}${p.amount}]`)).join('');

describe('the tour after an nYNAB import', () => {
  const { report } = nynabToBudget(cardMonths(), { currencyLocale: 'hi_IN', dateLocale: 'hi_IN' }, '2026-11-20');
  const tour = { accounts: report.accounts.length, walks: report.walks };

  it('says the accounts match, explains the headline, takes each cause in turn and ends with what they add up to', () => {
    const steps = importTourSteps(tour, monthName, isZero);
    expect(steps.map((s) => [s.id, s.anchor])).toEqual([
      ['accounts', 'accounts'],
      ['headline', 'available-to-budget'],
      ['card-payments', 'available-to-budget'],
      ['pre-ynab-debt', 'pre-ynab-debt'],
      ['later-months', 'available-to-budget'],
      ['card-debt', 'available-to-budget'],
      ['end', 'available-to-budget'],
    ]);
    expect(read(steps[0].body)).toMatch(/^All 2 accounts have the same balances/);
    expect(read(steps[1].body)).toBe(
      'YNAB showed [7000] Ready to Assign for November 2026. Here, Available to Budget is [7500]: [500] more. The next steps show where every bit of that comes from.',
    );
    expect(read(steps[3].body)).toContain('[8450] still to pay off');
    expect(read(steps[3].body)).toMatch(/Here: \[\+8450\]\.$/);
    expect(read(steps[6].body)).toBe(
      'YNAB’s [7000] and the steps you’ve seen make [7500], with nothing left unexplained. In December 2026, YNAB shows [500] and this budget [6900], for the same reasons.',
    );
  });

  it('says plainly when the steps don’t add up', () => {
    const [nov, dec] = tour.walks;
    const steps = importTourSteps({ ...tour, walks: [{ ...nov, ours: nov.ours + 25 }, dec] }, monthName, isZero);
    const end = steps[steps.length - 1];
    expect(end.title).toBe('Something is unexplained');
    expect(read(end.body)).toMatch(/^After these steps, \[25\] is still unexplained/);
  });

  it('has nothing to walk when the figures are the same', () => {
    const steps = importTourSteps(
      { accounts: 1, walks: [{ month: '2026-11', source: 10, ours: 10, lines: [] }] },
      monthName,
      isZero,
    );
    expect(steps.map((s) => s.id)).toEqual(['accounts', 'same', 'end']);
    expect(read(steps[0].body)).toMatch(/^Your account has the same balance/);
  });
});
