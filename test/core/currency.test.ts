import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';

const decimalDigits = (locale: string) => currencyOf(locale, null, locale).digits;

const india = currencyOf('hi_IN', null, 'en_IN');
const us = currencyOf('en_US', null, 'en_US');

describe('currency', () => {
  it('writes amounts with the currency sign, in English', () => {
    expect(india.format(5410069.67)).toBe('₹54,10,069.67');
    expect(india.format(-1000)).toBe('−₹1,000.00');
    expect(us.format(1519.52)).toBe('$1,519.52');
    expect(us.format(-0.001)).toBe('$0.00');
    expect(currencyOf('en_US', 'EUR', 'en_US').format(12)).toBe('$12.00');
    expect(us.format(12, 0)).toBe('$12');
  });
});

describe('decimal digits', () => {
  it('follow the currency locale, as desktop reads them from its bundles', () => {
    expect(decimalDigits('ja_JP')).toBe(0);
    expect(decimalDigits('ar_KW')).toBe(3);
    expect(decimalDigits('hi_IN')).toBe(2);
    expect(decimalDigits('xx_XX')).toBe(2);
    expect(currencyOf('ja_JP', null, 'ja_JP').digits).toBe(0);
    expect(currencyOf('hi_IN', null, 'en_IN')).toMatchObject({ code: 'INR', numbers: 'en-IN-u-nu-latn', digits: 2 });
    expect(currencyOf('ja_JP', null, 'ja_JP').plain(1234567)).toBe('1,234,567');
    expect(currencyOf('ar_KW', null, 'ar_KW').plain(1.5)).toBe('1.500');
  });
});

describe('desktop currency symbols', () => {
  it('takes the symbol from the locale bundle, not the ISO code, and keeps ₹ for INR', () => {
    // A mismatched ISO code follows the locale, as desktop does.
    expect(currencyOf('en_US', 'EUR', 'en_US').format(12)).toBe('$12.00');
    expect(currencyOf('zh_TW', null, 'zh_TW').format(12)).toBe('NT$12.00');
    expect(currencyOf('zh_HK', null, 'zh_HK').format(12)).toBe('HK$12.00');
    expect(currencyOf('ar_KW', null, 'ar_KW').format(12)).toBe('د.ك.\u200F12.000');
    expect(currencyOf('ru_RU', null, 'ru_RU').format(12)).toBe('12,00р.'); // as YNAB 4 writes roubles
    // INR keeps the rupee sign by choice, where desktop shows "Rs".
    expect(currencyOf('hi_IN', null, 'en_IN').format(12)).toBe('₹12.00');
    expect(currencyOf('en_US', 'INR', 'en_US').format(12)).toBe('₹12.00');
  });
});
