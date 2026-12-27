// A category bar's spoken words and tooltip (engine barWords) follow the view's own figures, so Hide Amounts' bullets
// reach them too: with amounts hidden, the phone's bar used to tell a screen reader "Spent $1,200.00".
import { describe, expect, it } from 'vitest';
import { type BarParts, barWords } from '../../src/engine/budget/plan';
import type { Currency } from '../../src/engine/budget/model';

const currency = {
  format: (n: number) => `$${(n / 1000).toFixed(2)}`,
  sign: (n: number) => Math.sign(n),
} as unknown as Currency;
const bar = {
  spent: 148_250,
  available: 239_350,
  over: 0,
  needed: 0,
  later: 0,
  tone: 'available',
} as unknown as BarParts;

describe('barWords', () => {
  it('says the figures in the currency by default', () => {
    expect(barWords(bar, undefined, currency)).toBe('Spent $148.25 · $239.35 left');
  });

  it('says what the view draws in place of a figure, so hidden amounts stay hidden', () => {
    const words = barWords(bar, undefined, currency, () => '•••');
    expect(words).toBe('Spent ••• · ••• left');
    expect(words).not.toMatch(/\d/);
  });
});
