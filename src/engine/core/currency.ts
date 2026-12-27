// Amounts in the budget's currency, rounded the way desktop rounds them.

import { dateTag, decimalDigits, desktopDateFormat } from './desktop-locales';
import { lookOfCulture, type NumberLook, separatorsOf } from './number-look';

export { decimalDigits };

/**
 * No typed amount reaches this, either way: below it every figure is exact to the cent in a double and in new YNAB's
 * milliunits (1e15 < 2^53), so Ready to Assign and every total add up to the cent. YNAB takes 999,999,999.99 and
 * refuses 12,345,678,901,234,567.89; past this a figure would be stored as a different number.
 */
export const AMOUNT_LIMIT = 1e12;

/** Rounds half away from zero to the currency's decimal places, so -12.345 becomes -12.35 as desktop shows it. */
export function roundAmount(amount: number, digits = 2): number {
  const scale = 10 ** digits;
  const units = Math.round(Math.abs(amount) * scale + 1e-7);
  return units === 0 ? 0 : (Math.sign(amount) * units) / scale;
}

/**
 * The app is always in English. The budget's locale (e.g. "hi_IN") only picks the region,
 * which sets number grouping and date order: "hi_IN" becomes "en-IN".
 */
function intlLocale(locale: string): string {
  const region = locale.split(/[_-]/)[1];
  const tag = region ? `en-${region}` : 'en-US';
  try {
    return `${Intl.getCanonicalLocales(tag)[0]}-u-nu-latn`;
  } catch {
    return 'en-US';
  }
}

// Currency by region, for budgets where YNAB 4 did not store an ISO code.
const REGION_CURRENCY: Record<string, string> = {
  IN: 'INR',
  US: 'USD',
  GB: 'GBP',
  IE: 'EUR',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  PT: 'EUR',
  FI: 'EUR',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  JP: 'JPY',
  SG: 'SGD',
  AE: 'AED',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  ZA: 'ZAR',
  BR: 'BRL',
  MX: 'MXN',
};

/** The budget's ISO currency code: the one YNAB 4 stored, else the usual one for the locale's region. */
function currencyCode(locale: string, iso?: string | null): string {
  return iso || REGION_CURRENCY[locale.split(/[_-]/)[1] ?? ''] || '';
}

// Desktop's currency symbol per locale, copied from its 175 currency bundles (रु as Rs). Dollar Duty
// shows ₹ for INR by choice, not desktop's Rs.
const SYMBOLS: Record<string, string> = {
  af_ZA: 'R',
  ar_AE: '',
  ar_BH: 'د.ب.‏',
  ar_DZ: 'د.ج.‏',
  ar_EG: 'ج.م.‏',
  ar_IQ: 'د.ع.‏',
  ar_JO: 'د.ا.‏',
  ar_KW: 'د.ك.‏',
  ar_LB: 'ل.ل.‏',
  ar_LY: 'د.ل.‏',
  ar_MA: 'د.م.‏',
  ar_OM: 'ر.ع.‏',
  ar_QA: 'ر.ق.‏',
  ar_SA: 'ر.س.‏',
  ar_SY: 'ل.س.‏',
  ar_TN: 'د.ت.‏',
  ar_YE: 'ر.ي.‏',
  arn_CL: '$',
  az_Cyrl_AZ: 'ман.',
  az_Latn_AZ: 'man.',
  be_BY: 'р.',
  bg_BG: 'лв',
  bn_BD: '৳',
  bs_Cyrl_BA: 'КМ',
  bs_Latn_BA: 'KM',
  ca_ES: '€',
  cs_CZ: 'Kč',
  cy_GB: '£',
  da_DK: 'kr',
  de_AT: '€',
  de_CH: 'SFr.',
  de_DE: '€',
  de_LI: 'CHF',
  de_LU: '€',
  dv_MV: 'ރ.',
  el_GR: '€',
  en_029: '$',
  en_AU: '$',
  en_BZ: 'BZ$',
  en_CA: '$',
  en_GB: '£',
  en_GH: '₵',
  en_IE: '€',
  en_JM: 'J$',
  en_LK: 'Rs',
  en_NG: '₦',
  en_NZ: '$',
  en_PH: 'Php',
  en_TT: 'TT$',
  en_UG: 'USh',
  en_US: '$',
  en_ZA: 'R',
  en_ZW: 'Z$',
  es_AR: '$',
  es_BO: '$b',
  es_CL: '$',
  es_CO: '$',
  es_CR: '₡',
  es_DO: 'RD$',
  es_EC: '$',
  es_ES: '€',
  es_GT: 'Q',
  es_HN: 'L.',
  es_MX: '$',
  es_NI: 'C$',
  es_PA: 'B/.',
  es_PE: 'S/.',
  es_PR: '$',
  es_PY: 'Gs',
  es_SV: '$',
  es_UY: '$U',
  es_VE: 'Bs',
  et_EE: 'kr',
  eu_ES: '€',
  fa_IR: 'ريال',
  fi_FI: '€',
  fil_PH: 'PhP',
  fo_FO: 'kr',
  fr_BE: '€',
  fr_CA: '$',
  fr_CH: 'SFr.',
  fr_FR: '€',
  fr_HT: 'G',
  fr_LU: '€',
  fr_MC: '€',
  fr_MU: 'Rs',
  fr_PF: 'Fr',
  fy_NL: '€',
  ga_IE: '€',
  gl_ES: '€',
  gu_IN: 'રૂ',
  he_IL: '₪',
  hi_IN: 'Rs',
  hr_BA: 'KM',
  hr_HR: 'kn',
  hu_HU: 'Ft',
  hy_AM: 'դր.',
  id_ID: 'Rp',
  is_IS: 'kr.',
  it_CH: 'SFr.',
  it_IT: '€',
  iu_Latn_CA: '$',
  ja_JP: '¥',
  ka_GE: 'Lari',
  kk_KZ: '₸',
  kn_IN: 'ರೂ',
  ko_KR: '₩',
  kok_IN: 'Rs',
  ky_KG: 'сом',
  lb_LU: '€',
  lt_LT: 'Lt',
  lv_LV: 'Ls',
  mi_NZ: '$',
  mk_MK: 'ден.',
  mn_MN: '₮',
  moh_CA: '$',
  mr_IN: 'Rs',
  ms_BN: '$',
  ms_MY: 'RM',
  mt_MT: 'Lm',
  nb_NO: 'kr',
  nl_AN: 'ƒ',
  nl_BE: '€',
  nl_NL: '€',
  nn_NO: 'kr',
  ns_ZA: 'R',
  pa_IN: 'ਰੁ',
  pl_PL: 'zł',
  pt_BR: 'R$',
  pt_PT: '€',
  quz_BO: '$b',
  quz_EC: '$',
  quz_PE: 'S/.',
  rm_CH: 'fr.',
  ro_RO: 'lei',
  ru_RU: 'р.',
  sa_IN: 'Rs',
  se_FI: '€',
  se_NO: 'kr',
  se_SE: 'kr',
  sk_SK: 'Sk',
  sl_SI: 'SIT',
  sma_NO: 'kr',
  sma_SE: 'kr',
  smj_NO: 'kr',
  smj_SE: 'kr',
  smn_FI: '€',
  sms_FI: '€',
  sq_AL: 'Lek',
  sr_Cyrl_BA: 'КМ',
  sr_Cyrl_CS: 'Дин.',
  sr_Latn_BA: 'KM',
  sr_Latn_CS: 'Din.',
  sv_FI: '€',
  sv_SE: 'kr',
  sw_KE: 'S',
  syr_SY: 'ل.س.‏',
  ta_IN: 'ரூ',
  te_IN: 'రూ',
  th_TH: '฿',
  tn_ZA: 'R',
  tr_TR: 'TL',
  tt_RU: 'р.',
  uk_UA: 'грн.',
  ur_PK: 'Rs',
  uz_Cyrl_UZ: 'сўм',
  uz_Latn_UZ: "su'm",
  vi_VN: '₫',
  xh_ZA: 'R',
  zh_CN: '￥',
  zh_HK: 'HK$',
  zh_MO: 'MOP',
  zh_SG: '$',
  zh_TW: 'NT$',
  zu_ZA: 'R',
};

/** The symbol desktop writes for the locale, from its own bundle ("Rs" for the rupee), as in an export file. */
export function desktopCurrencySymbol(locale: string, iso?: string | null): string {
  return SYMBOLS[locale] ?? currencySymbol(locale, iso);
}

function currencySymbol(locale: string, iso?: string | null): string {
  // The rupee sign, U+20B9: Dollar Duty shows it for INR on purpose, where desktop shows "Rs".
  if (currencyCode(locale, iso) === 'INR') return '\u20B9';
  // Desktop takes the symbol from the locale's bundle, never from the ISO code.
  const known = SYMBOLS[locale];
  if (known !== undefined) return known;
  // A locale desktop has no bundle for: the ISO code's narrow symbol, as before.
  const code = currencyCode(locale, iso);
  if (!code) return '';
  try {
    return (
      new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? ''
    );
  } catch {
    return '';
  }
}

/** The budget's currency and how it writes amounts and dates, as YNAB 4 keeps them in budgetMetaData. */
export interface Currency {
  /** The budget's currencyLocale, e.g. "hi_IN". */
  locale: string;
  /** The ISO code YNAB 4 stored, if any. */
  iso: string | null;
  /** The ISO code YNAB 4 stored, else the usual one for the locale's region; '' when neither is known. */
  code: string;
  /** The currency's symbol, as YNAB 4 shows it (₹ kept for INR, which differs from desktop by choice). */
  symbol: string;
  /** Decimal places of the currency. */
  digits: number;
  /** How it writes numbers and where its sign goes: what was chosen in Dollar Duty, else as YNAB 4 writes the locale. */
  look: NumberLook;
  /** What stands before its decimals: "." or ",", and in two rare looks "-" or "/". */
  decimal: string;
  /** The budget's dateLocale. */
  dateLocale: string;
  /** The Intl locales percentages and dates are written in (always English). `dates` ends in the budget's numeric date
   *  format ("-x-dmy-dot"), which Intl passes over and numericDate reads (src/engine/edit/dates.ts). */
  numbers: string;
  dates: string;
  /** An amount with the currency's symbol, the way YNAB 4 shows totals: "-₹1,000.00". */
  format(amount: number, digits?: number): string;
  /** An axis label in few characters, with the symbol: "$119M", "₹2L". */
  compact(amount: number): string;
  /** The amount without a symbol. `digits` other than the currency's own is only for a whole amount drawn without its ".00" (src/ui/kit/fit-text.ts). */
  plain(amount: number, digits?: number): string;
  /** -1, 0 or 1: zero is anything under half the currency's last decimal, the boundary desktop rounds at. */
  sign(amount: number): -1 | 0 | 1;
  /** True when an amount has nothing after the decimal point, to the currency's decimal places. */
  isWhole(amount: number): boolean;
  /** A sum typed in a text field, "1.200,50+300" as `look` writes numbers, to the currency's decimal places; null if it
   *  is not a sum. Rounded as YNAB 4 rounds it, or with `rounding` 'nynab' as new YNAB's field does. */
  parse(text: string, rounding?: SumRounding): number | null;
  /** The same for text that always has a "." for its decimals, whatever the look: the app's own number pad, an agent. */
  parsePad(text: string, rounding?: SumRounding): number | null;
  /** A date ("yyyy-mm-dd") the short way, "Oct 18". */
  date(iso: string): string;
  /** A date ("yyyy-mm-dd") the long way, "October 18, 2026". */
  longDate(iso: string): string;
  /** A date the register groups by: "Mon, Oct 18, 2026". */
  dayLabel(iso: string): string;
}

/** How a typed sum comes to whole cents. 'ynab4', desktop's roundAmount: half away from zero, so 1.005 is 1.01.
 *  'nynab', new YNAB's field: the figure as the computer holds it, rounded to cents (toFixed), so 1.005, held as
 *  1.00499…, is 1.00; 1.015 is 1.01, 1.006 is 1.01 and 2.675 (2.67499…) is 2.67, and only whole cents are kept
 *  (measured on YNAB; Math.round of ×100 would give 2.68, since 2.675 × 100 comes to 267.5). */
export type SumRounding = 'ynab4' | 'nynab';

/**
 * Works out "1200+300-50" style input, and "120×3÷4" from the budget cell's calculator, × and ÷ first as new YNAB's
 * does, rounded as the budget rounds amounts. Null if it is not a valid sum, divides by 0, or comes to
 * AMOUNT_LIMIT or more either way.
 */
function parseAmount(text: string, digits: number, rounding: SumRounding = 'ynab4'): number | null {
  // A figure copied from the screen carries U+2212; typed, it is a hyphen. Both subtract. A figure pasted from a statement
  // or the screen carries its currency sign ("$1,234.56"), which YNAB reads past (audit P1-4); and digits typed on an
  // Arabic, Persian or full-width keyboard are the same digits (audit P2-6, for right-to-left).
  const clean = asciiDigits(text)
    .replace(/,/g, '')
    .replace(/\s/g, '')
    .replace(/\p{Sc}/gu, '')
    .replace(/\u2212/g, '-')
    .replace(/\*/g, '×')
    .replace(/\//g, '÷');
  // An empty field is 0, as YNAB's; a sign with no figure ("$") is not a sum.
  if (!clean) return /^[\s,]*$/.test(text) ? 0 : null;
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([-+×÷](\d+\.?\d*|\.\d+))*[-+×÷]?$/.test(clean)) return null;
  const terms = clean.replace(/[-+×÷]$/, '').match(/^[-+]?(\d+\.?\d*|\.\d+)|[-+×÷](\d+\.?\d*|\.\d+)/g) ?? [];
  // A figure too long to hold exactly is refused even where the sum would bring it back in range.
  if (terms.some((t) => Math.abs(Number(t.replace(/^[-+×÷]/, ''))) >= AMOUNT_LIMIT)) return null;
  // × and ÷ before + and −, as new YNAB's field works it out ("10+5×2" is 20): each run of × and ÷ makes one term,
  // and the terms are added up.
  let total = 0;
  let term = Number(terms[0] ?? 0);
  for (const t of terms.slice(1)) {
    const n = Number(t.slice(1));
    if (t[0] === '×') term *= n;
    else if (t[0] === '÷') term /= n;
    else {
      total += term;
      term = t[0] === '-' ? -n : n;
    }
  }
  total += term;
  if (!Number.isFinite(total) || Math.abs(total) >= AMOUNT_LIMIT) return null;
  if (rounding === 'ynab4') return roundAmount(total, digits);
  const kept = Number(Math.abs(total).toFixed(digits));
  return kept === 0 ? 0 : Math.sign(total) * kept;
}

/**
 * A sum typed as `look` writes numbers, rewritten with a "." for the decimals and nothing between the thousands, for
 * parseAmount; null when it can only be a mistake ("1,234.56" where the comma is the decimal). A "." is every keyboard's
 * decimal key, so where it parts thousands it is still a decimal unless three figures follow it: with "123.456,78",
 * "1.234" is 1234 and "12.50" is 12.50.
 */
function plainSum(text: string, look: NumberLook, digits: number, symbol: string): string | null {
  const { group, decimal } = separatorsOf(look.number);
  // The Arabic keyboards' own decimal and thousands marks say which they are.
  let t = asciiDigits(text.replace(/\u066B/g, decimal).replace(/\u066C/g, ''));
  const at = symbol ? t.indexOf(symbol) : -1;
  if (at >= 0) {
    const [before, after] = [t.slice(0, at), t.slice(at + symbol.length)];
    // A sign inside a figure ("1$2"), more than one, or one with no figure is a mistake, never 12 or nothing.
    if ((/\d\s*$/.test(before) && /^\s*\d/.test(after)) || after.trim().startsWith(symbol) || !(before + after).trim())
      return null;
    t = before + after;
  }
  // "12-34" and "12/34" with these decimals are 12.34, not a sum: exactly the currency's decimal places, straight after a figure.
  if ((decimal === '-' || decimal === '/') && digits > 0)
    t = t.replace(new RegExp(`(\\d)${decimal}(\\d{${digits}})(?!\\d)`, 'g'), '$1.$2');
  if (group === "'") t = t.replace(/(\d)['’](?=\d{3})/g, '$1');
  t = t.replace(/\s/g, '');
  if (group === ',') return t;
  let wrong = false;
  const plain = t.replace(/[\d.,]+/g, (n) => {
    const commas = n.split(',').length - 1;
    const dots = n.split('.').length - 1;
    if (decimal === ',') {
      if (commas > 1 || (commas && n.lastIndexOf('.') > n.indexOf(','))) wrong = true;
      const [whole, fraction] = n.split(',');
      if (group !== '.') {
        // Only one mark parts nothing here: "12.50" from a keypad is a decimal, as "12,50" is.
        if (dots + commas > 1) wrong = true;
        return n.replace(',', '.');
      }
      if (!commas && dots === 1 && !/\.\d{3}$/.test(n)) return n;
      if (dots && !/^\d{1,3}(\.\d{3})+$/.test(whole)) wrong = true;
      return whole.replace(/\./g, '') + (commas ? `.${fraction}` : '');
    }
    // Spaces or apostrophes part the thousands: a lone "," is a decimal unless three figures follow it.
    if (commas === 1 && !dots && !/,\d{3}$/.test(n)) return n.replace(',', '.');
    return n;
  });
  return wrong ? null : plain;
}

/** Arabic-Indic, Persian and full-width digits, separators and signs as their ASCII forms, so "٣٤٫٥" and "１２" read as 34.5 and 12. */
function asciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19\u066B\u066C\uFF0E\uFF0C\uFF0B\uFF0D]/g, (c) => {
    const code = c.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    if (code >= 0xff10 && code <= 0xff19) return String(code - 0xff10);
    return { '\u066B': '.', '\u066C': ',', '\uFF0E': '.', '\uFF0C': ',', '\uFF0B': '+', '\uFF0D': '-' }[c] ?? c;
  });
}

function formatDay(locale: string, iso: string, options: Intl.DateTimeFormatOptions) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, options).format(new Date(y, m - 1, d));
}

/**
 * How a figure is drawn, in both views: money there ('pos'), money short ('neg') or neither ('zero'), by the
 * currency's own zero (`sign`), so ₹0.004, which reads "₹0.00", is never painted green or red.
 */
export function balanceKind(currency: Pick<Currency, 'sign'>, amount: number): 'neg' | 'zero' | 'pos' {
  return (['neg', 'zero', 'pos'] as const)[currency.sign(amount) + 1];
}

const made = new Map<string, Currency>();

/** The budget's currency, in the look chosen for it (else its locale's). Built once for each: the view asks on every change, and making the Intl formatters is not cheap. */
export function currencyOf(
  locale: string,
  iso: string | null,
  dateLocale: string,
  chosen?: NumberLook | null,
): Currency {
  const look = chosen ?? lookOfCulture(locale);
  const key = `${locale}|${iso}|${dateLocale}|${look.number}|${look.placement}`;
  const kept = made.get(key);
  if (kept) return kept;
  const currency = makeCurrency(locale, iso, dateLocale, look);
  made.set(key, currency);
  return currency;
}

/** `currency` in another look; its own locale's for none. */
export const withLook = (c: Currency, look: NumberLook | null | undefined): Currency =>
  currencyOf(c.locale, c.iso, c.dateLocale, look);

function makeCurrency(locale: string, iso: string | null, dateLocale: string, look: NumberLook): Currency {
  const digits = decimalDigits(locale);
  const { group, decimal, lakh } = separatorsOf(look.number);
  const numbers = `en-${lakh ? 'IN' : 'US'}-u-nu-latn`;
  const symbol = currencySymbol(locale, iso);
  const dates = `${intlLocale(dateLocale)}-x-${dateTag(desktopDateFormat(dateLocale))}`;
  // Intl writes it the English way; the look's own marks replace its. A figure never breaks at its spaces.
  const marks = (text: string) =>
    text.replace(/[.,]/g, (m) => (m === '.' ? decimal : group === ' ' ? '\u00A0' : group));
  const signed = (minus: string, number: string) =>
    `${minus}${look.placement === 'before' ? symbol : ''}${number}${look.placement === 'after' ? symbol : ''}`;
  // Desktop rounds to the currency's decimals, so amounts closer than this are the same.
  const half = 0.5 / 10 ** digits;
  const sign = (amount: number) => (amount >= half ? 1 : amount <= -half ? -1 : 0);
  const formats = new Map<number, Intl.NumberFormat>();
  const plain = (amount: number, d = digits) => {
    let f = formats.get(d);
    if (!f) {
      f = new Intl.NumberFormat(numbers, { minimumFractionDigits: d, maximumFractionDigits: d });
      formats.set(d, f);
    }
    return marks(f.format(amount));
  };
  const compacted = new Intl.NumberFormat(numbers, { notation: 'compact', maximumFractionDigits: 1 });
  return {
    locale,
    iso,
    code: currencyCode(locale, iso),
    symbol,
    digits,
    look,
    decimal,
    dateLocale,
    numbers,
    dates,
    plain,
    sign,
    isWhole: (amount) => Math.abs(amount - Math.round(amount)) < half,
    compact: (amount) => signed(amount < 0 ? '-' : '', marks(compacted.format(Math.abs(amount)))),
    parse: (text, rounding) => {
      const plainText = plainSum(text, look, digits, symbol);
      return plainText === null ? null : parseAmount(plainText, digits, rounding);
    },
    parsePad: (text, rounding) => parseAmount(text, digits, rounding),
    date: (iso) => formatDay(dates, iso, { month: 'short', day: 'numeric' }),
    longDate: (iso) => formatDay(dates, iso, { day: 'numeric', month: 'long', year: 'numeric' }),
    dayLabel: (iso) => formatDay(dates, iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    format: (amount, d = digits) => {
      const value = sign(amount) === 0 ? 0 : amount;
      // U+2212, the minus sign, on every negative figure on screen; files keep their hyphen.
      return signed(value < 0 ? '\u2212' : '', plain(Math.abs(value), d));
    },
  };
}
