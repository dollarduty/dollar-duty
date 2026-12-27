// Underfunded and Overfunded list what YNAB's own chips list for the same plan (2026-11-29), which is what Auto-Assign's
// Underfunded and Reduce Overfunding act on (auto-assign.ts):
// - Underfunded: a target still short, any overspent category (T-E1-X, Uncategorized), and a card's payment category
//   holding less than the card owes (DD E8 card, Test Card);
// - Overfunded: a target given more than it asks, and a card's payment category holding more than the card owes, up to
//   what it was assigned (DD E3 card, Visa Credit Card).
// Before, both read the target alone, so YNAB's 3 overspent categories, 6 cards and 2 cards went missing from them.
import { describe, expect, it } from 'vitest';
import { passesFilter } from '../../src/engine/budget/plan/filters';
import { currencyOf } from '../../src/engine/core/currency';
import type { TargetProgress } from '../../src/engine/core/targets';

const usd = currencyOf('en_US', 'USD', 'en_US');
const target = (state: TargetProgress['state']): TargetProgress => ({
  need: 10,
  asks: 10,
  over: 0,
  underfunded: state === 'underfunded' ? 5 : 0,
  funded: 5,
  left: 5,
  percent: 50,
  state,
  due: 'month',
  day: 30,
});

describe('Underfunded', () => {
  it('lists an overspent category with no target, as YNAB lists T-E1-X', () => {
    expect(passesFilter('underfunded', [0, -100, -100], usd)).toBe(true);
  });
  it('lists an overspent category whose target is funded', () => {
    expect(passesFilter('underfunded', [40, -60, -20], usd, target('funded'))).toBe(true);
  });
  it("lists a card's payment category overspent (DD E8 card) or holding less than the card owes", () => {
    expect(passesFilter('underfunded', [0, -30, -30], usd, undefined, 30)).toBe(true);
    expect(passesFilter('underfunded', [50, 0, 50], usd, undefined, 200)).toBe(true);
  });
  it("leaves out a card's payment category holding what the card owes, or more", () => {
    expect(passesFilter('underfunded', [100, -50, 50], usd, undefined, 50)).toBe(false);
    expect(passesFilter('underfunded', [100, -50, 50], usd, undefined, 0)).toBe(false);
  });
  it('still lists a short target, and leaves out a funded one', () => {
    expect(passesFilter('underfunded', [0, 0, 0], usd, target('underfunded'))).toBe(true);
    expect(passesFilter('underfunded', [10, 0, 10], usd, target('funded'))).toBe(false);
  });
});

describe('Overfunded', () => {
  it("lists a card's payment category holding more than the card owes (DD E3 card, Visa Credit Card)", () => {
    expect(passesFilter('overfunded', [100, -50, 50], usd, undefined, 0)).toBe(true);
    expect(passesFilter('overfunded', [399.5, 119.49, 563.99], usd, undefined, 559.49)).toBe(true);
  });
  it("leaves out a card's payment category holding just what the card owes", () => {
    expect(passesFilter('overfunded', [30, 0, 30], usd, undefined, 30)).toBe(false);
  });
  it('still lists an overfunded target, and nothing without one', () => {
    expect(passesFilter('overfunded', [100, 0, 100], usd, target('overfunded'))).toBe(true);
    expect(passesFilter('overfunded', [100, 0, 100], usd)).toBe(false);
  });
});
