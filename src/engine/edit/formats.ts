// How a budget writes money and dates, as New Budget, the imports and Settings choose it in both views: new YNAB's four
// menus (currency, where its sign goes, number format, date format), every choice offered for every currency YNAB 4 has.
// Each choice also settles the YNAB 4 cultures the budget is saved with (core/number-look.ts), so desktop always opens it.
import { decimalDigits, desktopCurrencySymbol } from '../core/currency';
import { desktopAmountFormat, desktopDateFormat } from '../core/desktop-locales';
import { currencyCultureFor, desktopCulture, desktopCultureFor } from '../core/desktop-cultures';
import {
  cultureForDates,
  cultureForLook,
  currencyName,
  DATE_FORMATS,
  type DateFormat,
  lookOfCulture,
  NUMBER_FORMATS,
  type NumberLook,
  type Placement,
  PLACEMENTS,
  sameLook,
  separatorsOf,
} from '../core/number-look';

/** What the budget is saved with: YNAB 4's cultures for money and dates, and the look Dollar Duty shows money in. */
export interface Formats {
  currencyLocale: string;
  dateLocale: string;
  look: NumberLook;
}

/** The formats a budget has, from its currency. */
export const formatsOf = (c: { locale: string; dateLocale: string; look: NumberLook }): Formats => ({
  currencyLocale: c.locale,
  dateLocale: c.dateLocale,
  look: c.look,
});

/** The formats of these cultures, money as they usually write it. */
export const usualFormats = (f: Pick<Formats, 'currencyLocale' | 'dateLocale'>): Formats => ({
  ...f,
  look: lookOfCulture(f.currencyLocale),
});

/** The currency `f` writes, by ISO code; '' when desktop has no such culture. */
export const currencyOfFormats = (f: Pick<Formats, 'currencyLocale'>): string =>
  desktopCulture(f.currencyLocale)?.iso ?? '';

/** Another currency, in the format it is usually written in: `language`'s own, or the date format's, else its main one. Unchanged when YNAB 4 hasn't `iso`. */
export function withCurrency(f: Formats, iso: string, language: string): Formats {
  const culture = currencyCultureFor(iso, [desktopCultureFor(language).name, f.dateLocale]);
  return culture ? usualFormats({ currencyLocale: culture.name, dateLocale: f.dateLocale }) : f;
}

/** Another number format or place for the sign, saved in the YNAB 4 culture nearest it: the budget's own while none is nearer. */
export function withNumbers(f: Formats, patch: Partial<NumberLook>, language: string): Formats {
  const look = { ...f.look, ...patch };
  const currencyLocale =
    cultureForLook(currencyOfFormats(f), look, [f.currencyLocale, desktopCultureFor(language).name]) ??
    f.currencyLocale;
  return { ...f, currencyLocale, look };
}

/** Another date format. */
export const withDates = (f: Formats, format: DateFormat, language: string): Formats => ({
  ...f,
  dateLocale: cultureForDates(format, [f.dateLocale, desktopCultureFor(language).name, f.currencyLocale]),
});

export const dateFormatOf = (f: Pick<Formats, 'dateLocale'>): DateFormat =>
  desktopDateFormat(f.dateLocale) as DateFormat;

/** 30 December 2026 as `format` writes it ("30/12/2026"): a day whose day and month can't be mistaken. */
const dateSample = (format: string): string => format.replace('YYYY', '2026').replace('MM', '12').replace('DD', '30');

const PLACEMENT_WORDS: Record<Placement, string> = {
  before: 'Before amount',
  after: 'After amount',
  hidden: 'Don’t show',
};

const placed = (placement: Placement, symbol: string, number: string) =>
  `${placement === 'before' ? symbol : ''}${number}${placement === 'after' ? symbol : ''}`;

/** The menus' words, the same in both views, and new YNAB's. */
export const FORMAT_WORDS = {
  currency: 'Currency',
  placement: 'Currency Placement',
  number: 'Number Format',
  date: 'Date Format',
  /** Under the menus of a budget being made. */
  later: 'You can change these later in Settings.',
};

/** The menus' choices beside new YNAB's own words for them; `symbol` is the currency's. */
export const placementOptions = (f: Formats, symbol: string): { value: Placement; label: string }[] =>
  PLACEMENTS.map((value) => ({ value, label: `${PLACEMENT_WORDS[value]} (${placed(value, symbol, f.look.number)})` }));
export const NUMBER_OPTIONS = NUMBER_FORMATS.map((value) => ({ value, label: value }));
export const DATE_OPTIONS = DATE_FORMATS.map((value) => ({ value, label: dateSample(value) }));

/**
 * What YNAB 4 will show, when that isn't what was chosen; null when it is, or when money is as the currency is usually
 * written here (₹1,23,456.78, which YNAB 4 groups its own way).
 */
export function ynab4Note(f: Formats): string | null {
  const usual = lookOfCulture(f.currencyLocale);
  if (sameLook(f.look, usual)) return null;
  const { group, decimal } = separatorsOf(usual.number);
  const digits = decimalDigits(f.currencyLocale);
  const number = `123${group}456${digits ? `${decimal}${'780'.slice(0, digits)}` : ''}`;
  const { symbolRight } = desktopAmountFormat(f.currencyLocale);
  return `YNAB4 doesn’t have this format. If you open the budget there, it shows \u2068${placed(symbolRight ? 'after' : 'before', desktopCurrencySymbol(f.currencyLocale), number)}\u2069.`;
}

/**
 * What to say before a change to a currency with fewer decimal places (dollars to yen): the budget's amounts aren't
 * converted, and those with more places are rounded to the new ones, as desktop rounds them. Null when nothing rounds.
 */
export function roundingWarning(f: Formats, next: Formats): string | null {
  const [from, to] = [decimalDigits(f.currencyLocale), decimalDigits(next.currencyLocale)];
  if (to >= from) return null;
  const name = currencyName(currencyOfFormats(next));
  const [has, rounded] =
    to === 0
      ? ['no decimal places', 'a whole number']
      : to === 1
        ? ['1 decimal place', '1 decimal place']
        : [`${to} decimal places`, `${to} decimal places`];
  return `${name} has ${has}. Amounts aren’t converted, and YNAB4 on your computer rounds each one to ${rounded}.`;
}
