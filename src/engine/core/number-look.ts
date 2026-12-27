// How Dollar Duty writes numbers, currency signs and dates: new YNAB's lists (its New Plan screen), offered for every
// currency. YNAB 4 has no such setting: it only knows the ways its 175 cultures write money (desktop-cultures.ts), so a
// budget always keeps one of those (`currencyLocale`), the nearest there is, and the exact look is kept in Dollar Duty's
// own file beside the budget (sync/entries-file.ts), under the culture it was chosen with. A date format needs no such
// file: YNAB 4's cultures have the same seven.
import {
  culturesOfCurrency,
  currencyCultureFor,
  DESKTOP_CULTURES,
  DESKTOP_CURRENCIES,
  desktopCulture,
} from './desktop-cultures';
import { decimalDigits, desktopAmountFormat, desktopDateFormat } from './desktop-locales';

/** 123456.78 as each of new YNAB's number formats writes it, in its order. The sample is the format's name. */
export const NUMBER_FORMATS = [
  '123,456.78',
  '123.456,78',
  '123 456.78',
  "123'456.78",
  '123 456-78',
  '123 456,78',
  '123,456/78',
  '1,23,456.78',
] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

/** Where the currency's sign goes, or that it isn't shown. */
export const PLACEMENTS = ['before', 'after', 'hidden'] as const;
export type Placement = (typeof PLACEMENTS)[number];

export interface NumberLook {
  number: NumberFormat;
  placement: Placement;
}

/** New YNAB's date formats, in its order. */
export const DATE_FORMATS = [
  'YYYY/MM/DD',
  'YYYY-MM-DD',
  'DD-MM-YYYY',
  'DD/MM/YYYY',
  'DD.MM.YYYY',
  'MM/DD/YYYY',
  'YYYY.MM.DD',
] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

/** What stands between a format's thousands, and before its decimals. */
export const separatorsOf = (number: NumberFormat): { group: string; decimal: string; lakh: boolean } =>
  number === '1,23,456.78'
    ? { group: ',', decimal: '.', lakh: true }
    : { group: number[3], decimal: number[7], lakh: false };

export const sameLook = (a: NumberLook, b: NumberLook): boolean => a.number === b.number && a.placement === b.placement;

/** A look as a file or this device's settings hold it, or null when it isn't one this version knows. */
export function readLook(value: unknown): NumberLook | null {
  const { number, placement } = (value ?? {}) as Partial<NumberLook>;
  return NUMBER_FORMATS.includes(number as NumberFormat) && PLACEMENTS.includes(placement as Placement)
    ? { number: number as NumberFormat, placement: placement as Placement }
    : null;
}

// Where money is counted in lakhs and crores.
const LAKH_COUNTRIES = ['IN'];

/** The look chosen for a budget now in `currencyLocale`, from its formats files' entries; null when none was, or this version can't read it. */
export const chosenLook = (
  entries: Record<string, { value: unknown }> | undefined,
  currencyLocale: string,
): NumberLook | null => readLook(entries?.[currencyLocale]?.value);

const looks = new Map<string, NumberLook>();

/**
 * How a budget in `currencyLocale` writes money until a look is chosen: as YNAB 4 writes it, but with a country's own
 * grouping where it groups in lakhs (₹1,23,456.78, which YNAB 4 writes Rs123,456.78).
 */
export function lookOfCulture(currencyLocale: string): NumberLook {
  const kept = looks.get(currencyLocale);
  if (kept) return kept;
  const { decimalSeparator, symbolRight } = desktopAmountFormat(currencyLocale);
  const sample = desktopCulture(currencyLocale)?.sample ?? '';
  // Its spaces are ones that never break a line.
  const group = (/9(.)876\1(?=543)/.exec(sample)?.[1] ?? ',').replace(/\s/, ' ');
  const lakh = group === ',' && LAKH_COUNTRIES.includes(currencyLocale.split('_').at(-1) ?? '');
  const number = lakh
    ? '1,23,456.78'
    : (NUMBER_FORMATS.find((n) => separatorsOf(n).group === group && separatorsOf(n).decimal === decimalSeparator) ??
      '123,456.78');
  const look: NumberLook = { number, placement: symbolRight ? 'after' : 'before' };
  looks.set(currencyLocale, look);
  return look;
}

// Tried after the person's own cultures, so a look several cultures share goes to a widely used one.
const WELL_KNOWN = ['nl_NL', 'fr_FR', 'en_IE', 'es_EC', 'fr_CA'];

/**
 * The YNAB 4 culture of `iso` nearest a look: the same decimals first, then the thousands, then the sign's side. Of
 * equals, the first of `near` (the budget's own culture, the person's language), else the currency's main one. Only
 * cultures with the currency's own decimal places count (YNAB 4's Latin Uzbek has none), so a look never rounds money.
 * Undefined when YNAB 4 hasn't the currency.
 */
export function cultureForLook(iso: string, look: NumberLook, near: readonly string[]): string | undefined {
  const main = currencyCultureFor(iso, near);
  if (!main) return undefined;
  const digits = decimalDigits(main.name);
  const want = separatorsOf(look.number);
  const score = (name: string) => {
    const has = lookOfCulture(name);
    const is = separatorsOf(has.number);
    return (
      (is.decimal === want.decimal ? 4 : 0) +
      (is.group === want.group ? 2 : 0) +
      (look.placement !== 'hidden' && has.placement === look.placement ? 1 : 0)
    );
  };
  const ranked = [...near, currencyCultureFor(iso, [])?.name ?? '', ...WELL_KNOWN];
  const place = (name: string) => (ranked.includes(name) ? ranked.indexOf(name) : ranked.length);
  return culturesOfCurrency(iso)
    .filter((c) => decimalDigits(c.name) === digits)
    .map((c) => c.name)
    .sort((a, b) => score(b) - score(a) || place(a) - place(b))[0];
}

// A common culture for each date format, English first where YNAB 4 has one.
const DATE_CULTURE: Record<DateFormat, string> = {
  'YYYY/MM/DD': 'en_ZA',
  'YYYY-MM-DD': 'sv_SE',
  'DD-MM-YYYY': 'nl_NL',
  'DD/MM/YYYY': 'en_GB',
  'DD.MM.YYYY': 'de_DE',
  'MM/DD/YYYY': 'en_US',
  'YYYY.MM.DD': 'hu_HU',
};

/** A YNAB 4 culture that writes dates as `format`: the first of `near` that does, else one of their language, else a common one. */
export function cultureForDates(format: DateFormat, near: readonly string[]): string {
  const writes = (name: string) => desktopCulture(name) !== undefined && desktopDateFormat(name) === format;
  const languages = near.map((n) => n.split('_')[0]);
  return (
    near.find(writes) ??
    DESKTOP_CULTURES.find((c) => languages.includes(c.name.split('_')[0]) && writes(c.name))?.name ??
    DATE_CULTURE[format]
  );
}

// New YNAB's names for the currencies YNAB 4 names otherwise.
const CLEARER_NAMES: Record<string, string> = {
  XPF: 'CFP Franc',
  BAM: 'Bosnian Convertible Mark',
  GEL: 'Georgian Lari',
  UYU: 'Uruguayan Peso',
  CNY: 'Chinese Renminbi (Yuan)',
  BRL: 'Brazilian Real',
  OMR: 'Omani Rial',
  MVR: 'Maldivian Rufiyaa',
  KGS: 'Kyrgyzstani Som',
  MNT: 'Mongolian Tugrik',
};
const FIRST = ['USD', 'GBP', 'CAD', 'AUD', 'EUR'];

/** Every currency YNAB 4 can open, in new YNAB's names and order: the five commonest, then the rest by name. */
export const CURRENCIES: readonly { iso: string; name: string; label: string }[] = (() => {
  const all = DESKTOP_CURRENCIES.map(({ iso, name }) => ({ iso, name: CLEARER_NAMES[iso] ?? name })).map((c) => ({
    ...c,
    label: `${c.name}–${c.iso}`,
  }));
  const first = FIRST.flatMap((iso) => all.filter((c) => c.iso === iso));
  return [...first, ...all.filter((c) => !FIRST.includes(c.iso)).sort((a, b) => a.name.localeCompare(b.name, 'en'))];
})();

/** The currency's name ("Indian Rupee"), or the code when YNAB 4 hasn't it. */
export const currencyName = (iso: string): string => CURRENCIES.find((c) => c.iso === iso)?.name ?? iso;
