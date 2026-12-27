// @vitest-environment happy-dom
// Cover overspending, as YNAB covers it (2026-11-29). Before, it started on the first category in the list (Pet Care,
// $0.00), offered no Ready to Assign, took no amount, and covering T-E1-X's −$100 from Pet Care just moved the −$100 to
// Pet Care. Now:
// - Ready to Assign is a source, chosen first when it holds the amount; otherwise nothing is chosen;
// - the amount starts at the overspending and can be less;
// - a source holding less than the amount can't be used, so covering never moves the overspending somewhere else;
// - every source in the list shows what it holds, the amount isolated so a right-to-left page keeps its minus sign.
import { describe, expect, it } from 'vitest';
import { coverDefault, coverFrom, TO_BUDGET } from '../../src/engine/edit';
import { pickLabel } from '../../src/desktop/budget/BalanceMenu';
import { currencyOf } from '../../src/engine/core/currency';

const usd = currencyOf('en_US', 'USD', 'en_US');
const M = '2026-11';
const overspent = [0, -100, -100] as [number, number, number];

describe('covering from Ready to Assign', () => {
  it('assigns the amount to the overspent category', () => {
    expect(coverFrom(100, overspent, M, TO_BUDGET, 18192.84, 'x', usd)).toEqual({ budget: 100, month: M, categoryId: 'x' });
  });
  it('is chosen first when it holds the overspending, and nothing is chosen when it does not', () => {
    expect(coverDefault(18192.84, 100, usd)).toBe(TO_BUDGET);
    expect(coverDefault(50, 100, usd)).toBe('');
    expect(coverDefault(0, 100, usd)).toBe('');
  });
});

describe('covering from a category', () => {
  it('moves the amount into the overspent category', () => {
    expect(coverFrom(100, overspent, M, 'g9', 100, 'x', usd)).toEqual({ move: 100, month: M, from: 'g9', to: 'x' });
  });
  it('can cover part of it', () => {
    expect(coverFrom(40, overspent, M, 'g9', 100, 'x', usd)).toEqual({ move: 40, month: M, from: 'g9', to: 'x' });
  });
  it('refuses a source holding less than the amount, as Pet Care at $0.00', () => {
    expect(coverFrom(100, overspent, M, 'pet', 0, 'x', usd)).toBeNull();
    expect(coverFrom(100, overspent, M, 'g6', 80, 'x', usd)).toBeNull();
    expect(coverFrom(100, overspent, M, TO_BUDGET, 50, 'x', usd)).toBeNull();
  });
  it('refuses nothing, or less', () => {
    expect(coverFrom(0, overspent, M, 'g9', 100, 'x', usd)).toBeNull();
    expect(coverFrom(-5, overspent, M, 'g9', 100, 'x', usd)).toBeNull();
  });
});

describe("a source's name in the list", () => {
  it('shows what it holds, isolated', () => {
    expect(pickLabel('Pet Care', 0, usd)).toBe('Pet Care — ⁨$0.00⁩');
    expect(pickLabel('T-E1-X', -100, usd)).toBe('T-E1-X — ⁨−$100.00⁩');
  });
});
