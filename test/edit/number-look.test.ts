// How a budget writes money and dates (core/number-look.ts): new YNAB's eight number formats and three sign placements for
// every currency, read back as typed in each, and always saved in a culture YNAB 4 can open, with the currency's own decimals.
import { describe, expect, it } from 'vitest';
import { currencyOf, desktopDateFormat } from '../../src/engine/budget/model';
import { DESKTOP_CULTURES, desktopCulture } from '../../src/engine/core/desktop-cultures';
import { decimalDigits } from '../../src/engine/core/desktop-locales';
import {
  CURRENCIES,
  cultureForDates,
  cultureForLook,
  DATE_FORMATS,
  lookOfCulture,
  NUMBER_FORMATS,
  PLACEMENTS,
  readLook,
} from '../../src/engine/core/number-look';
import {
  amountText,
  dayPlaceholder,
  editText,
  numericDate,
  onPad,
  padText,
  typedDay,
  typedSum,
} from '../../src/engine/edit';

const inLook = (
  number: (typeof NUMBER_FORMATS)[number],
  placement: (typeof PLACEMENTS)[number] = 'before',
  locale = 'en_US',
) => currencyOf(locale, null, 'en_US', { number, placement });
// The screen's grouping space never breaks a line.
const plain = (s: string) => s.replace(/\u00A0/g, ' ');

describe('writing money', () => {
  it('writes every number format as its own sample', () => {
    for (const n of NUMBER_FORMATS) expect(plain(inLook(n).plain(123456.78))).toBe(n);
  });

  it('puts the sign before, after or nowhere, the minus always first', () => {
    expect(PLACEMENTS.map((p) => inLook('123.456,78', p).format(-1234.5))).toEqual([
      '−$1.234,50',
      '−1.234,50$',
      '−1.234,50',
    ]);
  });

  it('shortens an axis label in the same look', () => {
    expect([
      inLook('123,456.78').compact(-1500),
      inLook('123.456,78', 'after').compact(1500),
      currencyOf('hi_IN', 'INR', 'hi_IN').compact(200000),
    ]).toEqual(['-$1.5K', '1,5K$', '₹2L']);
  });
});

describe('reading a typed amount', () => {
  // A dollar (2 places), a Kuwaiti dinar (3) and a yen (none).
  const LOCALES = ['en_US', 'ar_KW', 'ja_JP'];

  it('reads back everything it writes, on screen and in a field, in every format', () => {
    for (const number of NUMBER_FORMATS)
      for (const placement of PLACEMENTS)
        for (const locale of LOCALES) {
          const c = inLook(number, placement, locale);
          for (const units of [0, 1, 7, 10, 99, 100, 1234, 100000, 123456, 1234567, 99999999, 123456789]) {
            const n = units / 10 ** c.digits;
            const where = `${locale} ${number} ${placement} ${n}`;
            expect([where, c.parse(c.format(n))]).toEqual([where, n]);
            expect([where, c.parse(c.format(-n))]).toEqual([where, n === 0 ? 0 : -n]);
            expect([where, c.parse(c.plain(n))]).toEqual([where, n]);
            expect([where, c.parse(amountText(n, c))]).toEqual([where, n]);
            expect([where, c.parse(editText(n, c))]).toEqual([where, n]);
            expect([where, c.parse(`${editText(n, c)}+${editText(n, c)}`)]).toEqual([
              where,
              n === 0 ? null : Math.round(2 * units) / 10 ** c.digits,
            ]);
          }
        }
  });

  const typed = (number: (typeof NUMBER_FORMATS)[number], texts: string[]) =>
    texts.map((t) => typedSum(t, inLook(number)));

  it('takes a dot for thousands only where three figures follow it, as every keyboard’s decimal key is a dot', () => {
    expect(typed('123.456,78', ['1.234', '12.50', '12,50', '1.234,5', '1.234.567', '0.5', '1.234+0,50'])).toEqual([
      1234, 12.5, 12.5, 1234.5, 1234567, 0.5, 1234.5,
    ]);
  });

  it('refuses what can only be another format, rather than guess', () => {
    expect(typed('123,456.78', ['$', '$$', '1$2', '$ 5', '5$'])).toEqual([null, null, null, 5, 5]);
    expect(typed('123.456,78', ['1,234.56', '1,2,3', '1.23.456', '12.34,5'])).toEqual([null, null, null, null]);
    expect(typed('123 456,78', ['1,234.56', '1.234,56'])).toEqual([null, null]);
  });

  it('reads each other format’s own marks', () => {
    expect(typed('123,456.78', ['1,234', '1,234.5', '1.5', '10/4', '2*3'])).toEqual([1234, 1234.5, 1.5, 2.5, 6]);
    expect(typed('123 456.78', ['1 234.5', '12,50', '1,234'])).toEqual([1234.5, 12.5, 1234]);
    expect(typed('123 456,78', ['1 234,5', '1 234,50', '12.50'])).toEqual([1234.5, 1234.5, 12.5]);
    expect(typed("123'456.78", ["1'234.5", '1’234.50', '12,50'])).toEqual([1234.5, 1234.5, 12.5]);
    expect(typed('1,23,456.78', ['1,23,456.78', '12.5'])).toEqual([123456.78, 12.5]);
    // A dash or slash for decimals is one only before exactly the currency's places; else it still takes away or divides.
    expect(typed('123 456-78', ['12-34', '100-5', '100 - 20', '12.34'])).toEqual([12.34, 95, 80, 12.34]);
    expect(typed('123,456/78', ['1,234/56', '100/4', '100÷20'])).toEqual([1234.56, 25, 5]);
  });

  it('reads an Arabic keyboard’s decimal mark as a decimal in every format', () => {
    for (const n of NUMBER_FORMATS) expect([n, typedSum('١٬٢٣٤٫٥٠', inLook(n))]).toEqual([n, 1234.5]);
  });

  it('reads the number pad’s own text the same in every format, and shows it in the budget’s', () => {
    const dinar = inLook('123.456,78', 'before', 'ar_KW');
    expect(typedSum('1.234', dinar)).toBe(1234);
    expect(typedSum('1.234', onPad(dinar))).toBe(1.234);
    expect(padText('12.50+3', inLook('123.456,78'))).toBe('12,50+3');
  });
});

describe('what YNAB4 is given', () => {
  it('every currency in every look is saved in a culture of that currency, never one with other decimal places', () => {
    expect(CURRENCIES).toHaveLength(104);
    for (const { iso } of CURRENCIES) {
      const digits = new Set<number>();
      for (const number of NUMBER_FORMATS)
        for (const placement of PLACEMENTS) {
          const name = cultureForLook(iso, { number, placement }, ['en_US']) ?? '';
          expect([iso, desktopCulture(name)?.iso]).toEqual([iso, iso]);
          digits.add(decimalDigits(name));
        }
      expect([iso, digits.size]).toEqual([iso, 1]);
    }
  });

  it('a culture’s own look leaves a budget in a culture that writes the same', () => {
    for (const c of DESKTOP_CULTURES) {
      const look = lookOfCulture(c.name);
      const kept = cultureForLook(c.iso, look, [c.name]) ?? '';
      if (decimalDigits(kept) === decimalDigits(c.name)) expect([c.name, kept]).toEqual([c.name, c.name]);
    }
  });

  it('every date format is one of YNAB4’s, and every one of YNAB4’s is offered', () => {
    for (const f of DATE_FORMATS) expect(desktopDateFormat(cultureForDates(f, ['en_US']))).toBe(f);
    for (const c of DESKTOP_CULTURES) expect(DATE_FORMATS as readonly string[]).toContain(desktopDateFormat(c.name));
  });
});

it('reads and writes days as the date format chosen says', () => {
  const dates = (locale: string) => currencyOf('en_US', null, locale).dates;
  expect(DATE_FORMATS.map((f) => numericDate('2026-12-30', dates(cultureForDates(f, []))))).toEqual([
    '2026/12/30',
    '2026-12-30',
    '30-12-2026',
    '30/12/2026',
    '30.12.2026',
    '12/30/2026',
    '2026.12.30',
  ]);
  for (const c of DESKTOP_CULTURES)
    expect(typedDay(numericDate('2026-11-05', dates(c.name)), dates(c.name))).toBe('2026-11-05');
  expect(dayPlaceholder(dates('de_DE'))).toBe('dd.mm.yyyy');
});

it('takes only a look it knows from a file', () => {
  expect(readLook({ number: '123.456,78', placement: 'after' })).toEqual({ number: '123.456,78', placement: 'after' });
  for (const v of [
    null,
    undefined,
    7,
    {},
    { number: '1_2', placement: 'after' },
    { number: '123,456.78', placement: 'left' },
  ])
    expect(readLook(v)).toBe(null);
});
