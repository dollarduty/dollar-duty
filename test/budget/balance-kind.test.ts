// One rule for whether a figure is drawn as money there, money short or nothing: the currency's own zero, under half
// its last decimal, the boundary YNAB 4 desktop rounds at. A raw `n > 0` paints ₹0.004, which reads "₹0.00", green.
import { describe, expect, it } from 'vitest';
import { balanceKind } from '../../src/engine/budget/model';
import { progress } from '../../src/engine/budget/plan';
import { currencyOf } from '../../src/engine/core/currency';

const inr = currencyOf('hi_IN', null, 'en_IN');
const kwd = currencyOf('ar_KW', null, 'ar_KW');
const jpy = currencyOf('ja_JP', null, 'ja_JP');

describe('balanceKind', () => {
  it.each([
    [0, 'zero'],
    [0.004, 'zero'],
    [-0.004, 'zero'],
    [0.005, 'pos'],
    [-0.005, 'neg'],
    [1, 'pos'],
    [-1, 'neg'],
  ] as const)('%s rupees is %s', (amount, kind) => {
    expect(balanceKind(inr, amount)).toBe(kind);
    expect(balanceKind(inr, amount), 'agrees with the figure drawn').toBe(
      inr.format(amount).startsWith('\u2212') ? 'neg' : /[1-9]/.test(inr.format(amount)) ? 'pos' : 'zero',
    );
  });

  it("follows the currency's decimals", () => {
    expect(balanceKind(kwd, 0.0004)).toBe('zero');
    expect(balanceKind(kwd, 0.004)).toBe('pos');
    expect(balanceKind(jpy, -0.4)).toBe('zero');
    expect(balanceKind(jpy, -0.5)).toBe('neg');
  });
});

describe('progress, in the engine so both views draw the same bar', () => {
  it('is spent over spent plus available', () => {
    expect(progress([0, -25, 75], inr)).toMatchObject({
      spent: 25,
      of: 100,
      fraction: 0.25,
      overspent: false,
      funded: 1,
    });
    expect(progress([0, -100, -20], inr)).toMatchObject({ overspent: true, fraction: 1, funded: 0.8 });
  });
});
