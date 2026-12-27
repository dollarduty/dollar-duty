// Every negative figure on screen, phone and desktop, is written with the minus sign U+2212 "−", not the hyphen "-":
// it is the width of "+", sits on the digits' midline, and is read "minus" by a screen reader. Typing
// and pasting keep working with either, and the files Dollar Duty writes (CSV, QIF) keep the hyphen they always had.
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { summaryPart } from '../../src/engine/budget/plan/summary';

const MINUS = '−';

describe('the minus sign', () => {
  const inr = currencyOf('hi_IN', null, 'hi_IN');
  const usd = currencyOf('en_US', null, 'en_US');
  const jpy = currencyOf('ja_JP', null, 'ja_JP');

  it('is U+2212 on every negative figure', () => {
    expect(inr.format(-374.3)).toBe(`${MINUS}₹374.30`);
    expect(usd.format(-0.01)).toBe(`${MINUS}$0.01`);
    expect(jpy.format(-1200)).toBe(`${MINUS}¥1,200`);
    expect(inr.format(-9_999_999_999.99)).toBe(`${MINUS}₹9,99,99,99,999.99`);
  });

  it('never shows on a zero, nor on less than the smallest unit', () => {
    expect(usd.format(-0)).toBe('$0.00');
    expect(usd.format(-0.004)).toBe('$0.00');
  });

  it('writes a summary line taken away with it, and one added with "+"', () => {
    expect(summaryPart(-8.6, inr)).toBe(`${MINUS}₹8.60`);
    expect(summaryPart(540, inr)).toBe('+₹540.00');
    expect(summaryPart(-0.001, inr)).toBe('₹0.00');
  });

  it('is read back by parse, as typed or pasted', () => {
    expect(usd.parse('-5')).toBe(-5);
    expect(usd.parse(`${MINUS}5`)).toBe(-5);
    expect(usd.parse(`${MINUS}1,234.50`)).toBe(-1234.5);
    expect(usd.parse(`10${MINUS}2`)).toBe(8);
  });
});
