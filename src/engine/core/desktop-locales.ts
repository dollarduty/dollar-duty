// How desktop writes dates and amounts per locale, copied from the date formats, decimal separators and symbol places
// of its 175 locale bundles. Only the locales that differ from the most common value are listed.

const DATE_FORMATS: Record<string, string> = {
  'DD-MM-YYYY':
    'ar_DZ ar_MA ar_TN arn_CL bn_BD da_DK es_CL fo_FO fy_NL gu_IN hi_IN kn_IN kok_IN mr_IN nl_AN nl_NL pa_IN pt_PT sa_IN ta_IN te_IN',
  'DD.MM.YYYY':
    'az_Cyrl_AZ az_Latn_AZ be_BY bg_BG bs_Cyrl_BA bs_Latn_BA cs_CZ de_AT de_CH de_DE de_LI de_LU et_EE fi_FI fr_CH hr_BA hr_HR hy_AM is_IS it_CH ka_GE kk_KZ ky_KG mk_MK nb_NO nn_NO ro_RO ru_RU se_FI se_NO sk_SK sl_SI sma_NO smj_NO smn_FI sms_FI sr_Cyrl_BA sr_Cyrl_CS sr_Latn_BA sr_Latn_CS sv_FI tr_TR tt_RU uk_UA uz_Cyrl_UZ',
  'MM/DD/YYYY': 'en_029 en_PH en_US en_ZW es_PA fa_IR fil_PH moh_CA sw_KE',
  'YYYY-MM-DD': 'fr_CA ko_KR pl_PL se_SE sma_SE smj_SE sq_AL sv_SE',
  'YYYY.MM.DD': 'hu_HU lt_LT lv_LV mn_MN',
  'YYYY/MM/DD': 'af_ZA en_ZA eu_ES ja_JP ns_ZA tn_ZA xh_ZA zh_CN zh_TW zu_ZA',
};

// "decimalSeparator|alignSymbol", where the usual is ".|left".
const AMOUNT_FORMATS: Record<string, string> = {
  ',|left':
    'arn_CL da_DK de_AT es_AR es_BO es_CL es_CO es_CR es_EC es_PY es_UY es_VE fo_FO fr_BE fy_NL id_ID it_IT kk_KZ lv_LV nb_NO nl_AN nl_BE nl_NL nn_NO pt_BR quz_BO quz_EC se_NO sma_NO smj_NO',
  ',|right':
    'az_Cyrl_AZ az_Latn_AZ be_BY bs_Cyrl_BA bs_Latn_BA ca_ES cs_CZ de_DE de_LU el_GR es_ES eu_ES fi_FI fr_CA fr_FR fr_LU fr_MC gl_ES hr_BA hr_HR hu_HU is_IS ka_GE lb_LU lt_LT mk_MK mn_MN pl_PL pt_PT ro_RO ru_RU se_FI se_SE sk_SK sl_SI sma_SE smj_SE smn_FI sms_FI sq_AL sr_Cyrl_BA sr_Cyrl_CS sr_Latn_BA sr_Latn_CS sv_FI sv_SE tr_TR tt_RU uk_UA uz_Cyrl_UZ uz_Latn_UZ vi_VN',
  '-|right': 'ky_KG',
  '.|right': 'bg_BG dv_MV en_LK en_UG et_EE fr_HT fr_PF hy_AM',
  '/|left': 'fa_IR',
};

const byLocale = (table: Record<string, string>) =>
  new Map(Object.entries(table).flatMap(([value, locales]) => locales.split(' ').map((l) => [l, value] as const)));
const dateFormats = byLocale(DATE_FORMATS);
const amountFormats = byLocale(AMOUNT_FORMATS);

/** The date locale's short date format, as "DD/MM/YYYY", desktop's default where it has no bundle. */
export function desktopDateFormat(dateLocale: string): string {
  return dateFormats.get(dateLocale) ?? 'DD/MM/YYYY';
}

/** The currency locale's decimal separator and the side its symbol is written on. */
export function desktopAmountFormat(currencyLocale: string): { decimalSeparator: string; symbolRight: boolean } {
  const [decimalSeparator, align] = (amountFormats.get(currencyLocale) ?? '.|left').split('|');
  return { decimalSeparator, symbolRight: align === 'right' };
}

const SEPARATORS = { slash: '/', dash: '-', dot: '.' } as const;

/** A date format as the end of an Intl locale: "DD.MM.YYYY" is "dmy-dot". */
export function dateTag(format: string): string {
  const sep = format.replace(/[A-Z]/g, '')[0];
  const order = format
    .split(sep)
    .map((p) => p[0].toLowerCase())
    .join('');
  return `${order}-${Object.entries(SEPARATORS).find(([, s]) => s === sep)?.[0]}`;
}

/** The order ("dmy") and separator a locale ending in dateTag names; null for a locale without one. */
export function readDateTag(locale: string): { order: string; sep: string } | null {
  const found = /-x-([dmy]{3})-(slash|dash|dot)$/.exec(locale);
  return found && { order: found[1], sep: SEPARATORS[found[2] as keyof typeof SEPARATORS] };
}

// YNAB 4 does not store the decimal places in the budget: desktop reads them from the currency bundle of
// the budget's currencyLocale, so they are copied from those bundles.
// Of the 175 locales, 165 have 2; the rest are listed here.
const EXCEPTIONS: Record<string, number> = {
  ar_BH: 3,
  ar_EG: 3,
  ar_JO: 3,
  ar_KW: 3,
  ar_TN: 3,
  id_ID: 0,
  is_IS: 0,
  ja_JP: 0,
  ko_KR: 0,
  uz_Latn_UZ: 0,
};

export function decimalDigits(currencyLocale: string): number {
  return EXCEPTIONS[currencyLocale] ?? 2;
}
