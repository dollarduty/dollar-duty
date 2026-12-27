// @vitest-environment happy-dom
import { render } from '../support/render';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { applyFreshTillKey, applyKey, applyTillKey, NumberKeys } from '../../src/ui/kit';

/** A sum typed on the pad, read in a currency with `digits` decimal places (yen 0, dollar 2, Kuwaiti dinar 3). */
const evaluate = (text: string, digits = 2) =>
  currencyOf(({ 0: 'ja_JP', 2: 'en_US', 3: 'ar_KW' } as Record<number, string>)[digits], null, 'en_US').parse(text);

describe('budget keypad sums', () => {
  it('adds and subtracts', () => {
    expect(evaluate('30000')).toBe(30000);
    expect(evaluate('1200+300-50.25')).toBe(1449.75);
    expect(evaluate('1,200.5')).toBe(1200.5);
    expect(evaluate('100+')).toBe(100);
    expect(evaluate('')).toBe(0);
    expect(evaluate('-20')).toBe(-20);
  });

  it('rejects anything else', () => {
    expect(evaluate('1++2')).toBeNull();
    expect(evaluate('2**3')).toBeNull();
    expect(evaluate('1.2.3')).toBeNull();
  });
});

describe('budget cell calculator', () => {
  it('multiplies and divides before it adds and subtracts, as nYNAB’s field does', () => {
    expect(evaluate('120×3÷4')).toBe(90);
    expect(evaluate('10+5×2')).toBe(20);
    expect(evaluate('100-20÷4×2')).toBe(90);
    expect(evaluate('2×3+4×5')).toBe(26);
    expect(evaluate('-10+5×2')).toBe(0);
    expect(evaluate('5÷0+1')).toBeNull();
    expect(evaluate('100÷3')).toBe(33.33);
    expect(evaluate('5÷0')).toBeNull();
    expect(applyKey('12+', false, '×')).toBe('12×');
    expect(applyKey('12×3', false, '.')).toBe('12×3.');
  });
});

describe('currencies without two decimal places', () => {
  it('rounds sums to the currency', () => {
    expect(evaluate('100.6', 0)).toBe(101);
    expect(evaluate('1.2345', 3)).toBe(1.235);
    expect(evaluate('1.2345')).toBe(1.23);
  });
  it("stops typing at the currency's decimals", () => {
    expect(applyKey('12', false, '.', 0)).toBe('12');
    expect(applyKey('1.23', false, '4', 3)).toBe('1.234');
    expect(applyKey('1.234', false, '5', 3)).toBe('1.234');
    expect(applyKey('1.23', false, '4')).toBe('1.23');
  });
  it('writes amounts rounded half away from zero to the currency', () => {
    expect(evaluate('-12.345')).toBe(-12.35);
    expect(evaluate('1234.5', 0)).toBe(1235);
    expect(evaluate('-0.0004', 3)).toBe(0);
    expect(evaluate('1.0005', 3)).toBe(1.001);
  });
});

describe('transaction pad fills from the right', () => {
  const type = (keys: string[], digits = 2, start = '') => keys.reduce((t, k) => applyTillKey(t, k, digits), start);
  it('shifts digits in from the right', () => {
    expect(type(['1'])).toBe('0.01');
    expect(type(['1', '2'])).toBe('0.12');
    expect(type(['1', '2', '3'])).toBe('1.23');
    expect(type(['4', '00', '00'])).toBe('400.00');
    expect(type(['0'])).toBe('');
  });
  it('deletes back out to blank', () => {
    expect(type(['back'], 2, '1.23')).toBe('0.12');
    expect(type(['back', 'back'], 2, '1.23')).toBe('0.01');
    expect(type(['back', 'back', 'back'], 2, '1.23')).toBe('');
  });
  it('fills each term of a sum on its own', () => {
    expect(type(['1', '2', '3', '+', '5'])).toBe('1.23+0.05');
    expect(type(['back'], 2, '1.23+')).toBe('1.23');
    expect(type(['back'], 2, '1.23+0.05')).toBe('1.23+');
    expect(evaluate(type(['1', '2', '3', '+', '5', '00']))).toBe(6.23);
  });
  it('ignores an operator before any amount', () => {
    expect(type(['-', '4', '4'])).toBe('0.44');
    expect(type(['+', '4', '4'])).toBe('0.44');
    expect(type(['4', '4', '-', '1'])).toBe('0.44-0.01');
  });
  it('continues from an amount being edited', () => {
    expect(type(['7'], 2, '12.5')).toBe('125.07');
    expect(type(['back'], 2, '12.5')).toBe('1.25');
  });
  it("follows the currency's decimals", () => {
    expect(type(['1', '2'], 0)).toBe('12');
    expect(type(['1', '2'], 3)).toBe('0.012');
  });
});

describe('budget pad fills from the right too', () => {
  it('starts over on the first digit or Delete of a fresh amount', () => {
    expect(applyFreshTillKey('400', true, '1')).toBe('0.01');
    expect(applyFreshTillKey('400', true, 'back')).toBe('');
    expect(applyFreshTillKey('400', true, '1', 0)).toBe('1');
  });
  it('keeps the amount for an operator, and edits it from the right after that', () => {
    expect(applyFreshTillKey('12.50', true, '+')).toBe('12.50+');
    expect(applyFreshTillKey('12.50', false, '5')).toBe('125.05');
    expect(applyFreshTillKey('12.50', false, 'back')).toBe('1.25');
  });
});

describe('transaction pad × ÷ + − and =', () => {
  /** Keys tapped one after another, with '=' reading the sum in a currency of `digits` decimal places. */
  const tap = (keys: string[], digits = 2) =>
    keys.reduce((t, k) => applyTillKey(t, k, digits, (s) => evaluate(s, digits)), '');

  it('adds and subtracts amounts that each fill from the right', () => {
    expect(tap(['1', '2', '5', '0', '+', '3', '5', '0'])).toBe('12.50+3.50');
    expect(tap(['1', '2', '5', '0', '+', '3', '5', '0', '='])).toBe('16.00');
    expect(tap(['1', '0', '0', '0', '-', '2', '5', '0', '='])).toBe('7.50');
    expect(tap(['1', '0', '0', '0', '-', '2', '5', '0', '+', '1', '0', '0', '='])).toBe('8.50');
  });

  it('multiplies and divides by a whole number typed as it is', () => {
    expect(tap(['1', '2', '5', '0', '×', '3'])).toBe('12.50×3');
    expect(tap(['1', '2', '5', '0', '×', '3', '='])).toBe('37.50');
    expect(tap(['9', '0', '0', '0', '÷', '4', '='])).toBe('22.50');
    expect(tap(['1', '0', '0', '÷', '3', '='])).toBe('0.33');
    expect(tap(['1', '2', '5', '0', '×', '1', '2'])).toBe('12.50×12');
    expect(tap(['1', '2', '5', '0', '×', '1', '2', '='])).toBe('150.00');
  });

  it('multiplies and divides first, as nYNAB’s field does', () => {
    expect(tap(['1', '0', '0', '0', '+', '5', '0', '0', '×', '2', '='])).toBe('20.00');
    expect(tap(['1', '0', '0', '0', '×', '2', '+', '5', '0', '0', '='])).toBe('25.00');
    expect(tap(['1', '2', '0', '0', '×', '3', '÷', '4', '='])).toBe('9.00');
  });

  it('does not multiply by zero or divide by it', () => {
    expect(tap(['5', '0', '0', '×', '0'])).toBe('5.00×0');
    expect(tap(['5', '0', '0', '×', '0', '0', '5'])).toBe('5.00×5');
    expect(tap(['5', '0', '0', '÷', '0', '='])).toBe('5.00÷0');
    expect(tap(['5', '0', '0', '×', '0', '='])).toBe('');
  });

  it('replaces an operator typed straight after another one', () => {
    expect(tap(['5', '0', '0', '+', '×'])).toBe('5.00×');
    expect(tap(['5', '0', '0', '×', '-'])).toBe('5.00-');
    expect(tap(['5', '0', '0', '÷', '+', '2', '='])).toBe('5.02');
  });

  it('waits for an amount before taking an operator', () => {
    for (const op of ['+', '-', '×', '÷', '=']) expect(tap([op])).toBe('');
  });

  it('deletes a typed factor, then its operator, then goes back to filling from the right', () => {
    expect(tap(['1', '2', '5', '0', '×', '1', '2', 'back'])).toBe('12.50×1');
    expect(tap(['1', '2', '5', '0', '×', '1', '2', 'back', 'back'])).toBe('12.50×');
    expect(tap(['1', '2', '5', '0', '×', '1', '2', 'back', 'back', 'back'])).toBe('12.50');
    expect(tap(['1', '2', '5', '0', '×', '1', '2', 'back', 'back', 'back', 'back'])).toBe('1.25');
  });

  it('leaves a lone amount alone on =, and a sum ending in an operator reads as the amount so far', () => {
    expect(tap(['1', '2', '5', '0', '='])).toBe('12.50');
    expect(tap(['1', '2', '5', '0', '+', '='])).toBe('12.50');
  });

  it('can carry on after =', () => {
    expect(tap(['1', '2', '5', '0', '×', '3', '=', '+', '5', '0', '='])).toBe('38.00');
    expect(tap(['1', '2', '5', '0', '×', '3', '=', '÷', '2', '='])).toBe('18.75');
  });

  it('rounds to the currency', () => {
    expect(tap(['2', '0', '0', '÷', '3', '='])).toBe('0.67');
    expect(tap(['1', '0', '0', '÷', '3', '×', '3', '='])).toBe('1.00');
    expect(tap(['1', '0', '0', '0'], 0)).toBe('1000');
    expect(tap(['1', '0', '0', '0', '÷', '3', '='], 0)).toBe('333');
    expect(tap(['1', '0', '0', '0', '÷', '3', '='], 3)).toBe('0.333');
  });

  it('reads whatever it settles to the same value the form saves', () => {
    for (const keys of [
      ['1', '2', '5', '0', '×', '3'],
      ['9', '9', '9', '9', '÷', '7'],
      ['1', '5', '0', '0', '+', '2', '5', '-', '1', '0', '×', '2'],
    ]) {
      expect(evaluate(tap([...keys, '=']))).toBe(evaluate(tap(keys)));
    }
  });

  it('shows no 00 key and a layout of digits, × ÷ + − =, delete and Done', () => {
    const host = document.createElement('div');
    render(createElement(NumberKeys, { haptics: false, onKey: () => {}, onDone: () => {} }), host);
    const labels = [...host.querySelectorAll('.keys button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
    );
    expect(labels).toEqual(['7', '8', '9', '×', '÷', '4', '5', '6', '+', '−', '1', '2', '3', '=', '0', 'back', 'Done']);
  });
});
