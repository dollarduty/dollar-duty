// The sums the Budget screens draw from: a group's totals are the money its rows hold,
// rounded as the engine rounds (UI-34).
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { visibleGroups } from '../../src/ui/tabs/budget/budget-view';

const usd = currencyOf('en_US', 'USD', 'en_US');

describe('visibleGroups (UI-34)', () => {
  it("adds a group's rows to the cent, with no floating-point remainder", () => {
    const [g] = visibleGroups(
      [['G', [{ id: 'a' }, { id: 'b' }]]],
      { a: [0.1, -0.1, 0.1], b: [0.2, -0.2, 0.2] },
      'all',
      usd,
    );
    expect([g.budgeted, g.outflows, g.available]).toEqual([0.3, -0.3, 0.3]);
  });

  it('keeps a three-decimal currency to its three places', () => {
    const kwd = currencyOf('ar_KW', 'KWD', 'ar_KW');
    const [g] = visibleGroups(
      [['G', [{ id: 'a' }, { id: 'b' }]]],
      { a: [0.001, 0, 0.001], b: [0.002, 0, 0.002] },
      'all',
      kwd,
    );
    expect(g.available).toBe(0.003);
  });
});
