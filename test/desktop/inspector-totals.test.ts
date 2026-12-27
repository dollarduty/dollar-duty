// The inspector's Toolkit totals: overspending among the categories read (Available below zero), and what their
// schedules take out this month (Month.upcoming, the engine's signed scheduled net). Made-up fixture figures only.
import { describe, expect, test } from 'vitest';
import { overspentTotal, upcomingTotal } from '../../src/desktop/model/inspector-totals';
import { currencyOf } from '../../src/engine/core/currency';
import type { Month } from '../../src/engine/budget/model';

const usd = currencyOf('en_US', 'USD', 'en_US');
const inr = currencyOf('hi_IN', null, 'en_IN');

const month = {
  month: '2026-12',
  categories: {
    rent: [1200, -1200, 0],
    food: [300, -340.5, -40.5],
    fun: [50, -72.25, -22.25],
    bills: [80, -41.3, 38.7],
  },
  upcoming: { rent: -1200, food: -25.5, bills: 60, gone: -99 },
} as unknown as Month;

describe('total overspent', () => {
  test('adds only the categories whose Available is below zero', () => {
    expect(overspentTotal(month, ['rent', 'food', 'fun', 'bills'], usd)).toBe(-62.75);
  });
  test('for one picked category or missing ids', () => {
    expect(overspentTotal(month, ['food'], usd)).toBe(-40.5);
    expect(overspentTotal(month, ['rent'], usd)).toBe(0);
    expect(overspentTotal(month, ['missing'], usd)).toBe(0);
  });
  test('nothing picked or none overspent is zero, never a negative zero', () => {
    expect(overspentTotal(month, [], usd)).toBe(0);
    expect(overspentTotal(month, ['rent', 'bills'], usd)).toBe(0);
    expect(Object.is(overspentTotal(month, ['rent'], usd), 0)).toBe(true);
  });
  test('rounds to the currency decimals, as a group total does', () => {
    const fractional = { ...month, categories: { a: [0, 0, -1 / 3], b: [0, 0, -1 / 3] } } as unknown as Month;
    expect(overspentTotal(fractional, ['a', 'b'], usd)).toBe(-0.67);
    expect(overspentTotal(fractional, ['a', 'b'], inr)).toBe(-0.67);
  });
});

describe('upcoming scheduled transactions this month', () => {
  test('nets scheduled inflows against outflows, signed as Activity', () => {
    expect(upcomingTotal(month, ['rent', 'food', 'bills'], usd)).toBe(-1165.5);
  });
  test('for one category, none scheduled, and categories the month does not list', () => {
    expect(upcomingTotal(month, ['food'], usd)).toBe(-25.5);
    expect(upcomingTotal(month, ['fun', 'missing'], usd)).toBe(0);
    expect(Object.is(upcomingTotal(month, ['fun'], usd), 0)).toBe(true);
  });
  test('rounds to the currency decimals and ignores schedules of categories not asked for', () => {
    const fractional = { ...month, upcoming: { a: -1 / 3, b: -1 / 3, gone: 999 } } as unknown as Month;
    expect(upcomingTotal(fractional, ['a', 'b'], usd)).toBe(-0.67);
  });
});
