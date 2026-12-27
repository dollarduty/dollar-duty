// src/engine/edit's rules on their own: typed amounts, splits in whole minor units, and the money-moving cap
// (R9).
import { describe, expect, test } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { distribute, moveChange, moveChanges, splitOf, TO_BUDGET, typedAmount, typedSum } from '../../src/engine/edit';

const USD = currencyOf('en_US', 'USD', 'en_US');
const KWD = currencyOf('ar_KW', 'KWD', 'ar_KW');

describe('typed amounts', () => {
  test('a keyboard’s * and / are × and ÷', () => {
    expect(typedSum('12*3', USD)).toBe(36);
    expect(typedSum('100/3', USD)).toBe(33.33);
    expect(typedSum('12×3', USD)).toBe(36);
  });
  test('an amount that can’t be negative', () => {
    expect(typedAmount('−5', USD)).toBeNull();
    expect(typedSum('−5', USD)).toBe(-5);
    expect(typedAmount('', USD)).toBe(0);
  });
});

describe('splits in whole minor units', () => {
  test('one blank line takes what is left; two leave it unassigned', () => {
    expect(splitOf(-10.01, [-3.34, null], USD)).toEqual({ amounts: [-3.34, -6.67], remaining: 0, balanced: true });
    const two = splitOf(-10.01, [-3.34, null, null], USD);
    expect(two.remaining).toBe(-6.67);
    expect(two.balanced).toBe(false);
  });
  test('a line that isn’t an amount never balances', () => {
    expect(splitOf(-10, [Number.NaN, null], USD).balanced).toBe(false);
  });
  test('exact past where floating point slips', () => {
    expect(
      splitOf(2549784134177.193, [387791367223.445, 830687762994.625, 529690288225.851, 801614715733.271], KWD)
        .remaining,
    ).toBe(0.001);
  });
  test('Distribute shares what is left among the empty lines, odd units first', () => {
    expect(distribute(-10.01, [-4, 0, 0], [false, true, true], USD)).toEqual([-4, -3, -3.01]);
    expect(distribute(10.01, [0, 0], [true, true], USD)).toEqual([5.01, 5]);
  });
});

describe('moving money (R9)', () => {
  test('out of a category: never more than it holds', () => {
    expect(moveChange(30, 'm', 'a', 30, 'b', USD)).toEqual({ move: 30, month: 'm', from: 'a', to: 'b' });
    expect(moveChange(30.01, 'm', 'a', 30, 'b', USD)).toBeNull();
    expect(moveChange(5, 'm', 'a', -10, 'b', USD)).toBeNull();
    expect(
      moveChanges(
        [
          { categoryId: 'b', amount: 20 },
          { categoryId: 'c', amount: 10.01 },
        ],
        'm',
        'a',
        30,
        false,
        USD,
      ),
    ).toBeNull();
  });

  test('moves to or from Available to Budget by the category’s own budgeted figure, before the other legs', () => {
    const legs = [
      { categoryId: 'b', amount: 5 },
      { categoryId: TO_BUDGET, amount: 20.1 },
    ];
    expect(moveChanges(legs, 'm', 'a', 30, false, USD, 12.3)).toEqual([
      { budget: -7.8, month: 'm', categoryId: 'a' },
      { move: 5, month: 'm', from: 'a', to: 'b' },
    ]);
    expect(moveChanges(legs, 'm', 'a', -30, true, USD, 12.3)).toEqual([
      { budget: 32.4, month: 'm', categoryId: 'a' },
      { move: 5, month: 'm', from: 'b', to: 'a' },
    ]);
    // More than it holds, twice, or with no budgeted figure to start from: nothing.
    expect(moveChanges(legs, 'm', 'a', 25, false, USD, 12.3)).toBeNull();
    expect(moveChanges([legs[1], legs[1]], 'm', 'a', 100, false, USD, 0)).toBeNull();
    expect(moveChanges(legs, 'm', 'a', 30, false, USD)).toBeNull();
  });

  test('covering overspending takes from wherever there is money', () => {
    expect(moveChanges([{ categoryId: 'b', amount: 20 }], 'm', 'a', -20, true, USD)).toEqual([
      { move: 20, month: 'm', from: 'b', to: 'a' },
    ]);
  });
});
