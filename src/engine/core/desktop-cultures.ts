// The currencies and cultures YNAB 4 desktop offers when it creates a budget,
// in its own order, as the app itself reported them when run (oracle/). A budget's currencyLocale and dateLocale
// must be one of these: desktop cannot open another (en_IN is not one;
// India is hi_IN). `sample` is desktop's own formatCurrency(9876543.21) for the culture, the label of its format choice.

export interface DesktopCurrency {
  iso: string;
  name: string;
}

export interface DesktopCulture {
  /** The locale name, as currencyLocale and dateLocale hold it: "en_GB". */
  name: string;
  englishName: string;
  /** The ISO code of the culture's currency. */
  iso: string;
  /** 9876543.21 as the culture writes money. */
  sample: string;
}

const CURRENCY_ROWS = [
  'ALL|Albanian Lek',
  'DZD|Algerian Dinar',
  'ARS|Argentine Peso',
  'AMD|Armenian Dram',
  'AUD|Australian Dollar',
  'AZM|Azerbaijanian Manat',
  'BHD|Bahraini Dinar',
  'BDT|Bangladeshi Taka',
  'BYR|Belarusian Ruble',
  'BZD|Belize Dollar',
  'BOB|Boliviano',
  'BND|Brunei Dollar',
  'BGL|Bulgarian Lev',
  'CAD|Canadian Dollar',
  'XPF|CFP franc',
  'CLP|Chilean Peso',
  'COP|Colombian Peso',
  'BAM|Convertible Marks',
  'CRC|Costa Rican Colon',
  'HRK|Croatian Kuna',
  'CZK|Czech Koruna',
  'DKK|Danish Krone',
  'DOP|Dominican Peso',
  'EGP|Egyptian Pound',
  'EEK|Estonian Kroon',
  'EUR|Euro',
  'GHS|Ghanaian Cedi',
  'GTQ|Guatemalan Quetzal',
  'HTG|Haitian Gourde',
  'HNL|Honduran Lempira',
  'HKD|Hong Kong Dollar',
  'HUF|Hungarian Forint',
  'ISK|Icelandic Krona',
  'INR|Indian Rupee',
  'IDR|Indonesian Rupiah',
  'IRR|Iranian Rial',
  'IQD|Iraqi Dinar',
  'ILS|Israeli New Shekel',
  'JMD|Jamaican Dollar',
  'JPY|Japanese Yen',
  'JOD|Jordanian Dinar',
  'KZT|Kazakhstani Tenge',
  'KES|Kenyan Shilling',
  'KRW|Korean Won',
  'KWD|Kuwaiti Dinar',
  'GEL|Lari',
  'LVL|Latvian Lats',
  'LBP|Lebanese Pound',
  'LYD|Libyan Dinar',
  'LTL|Lithuanian Litas',
  'MOP|Macao Pataca',
  'MKD|Macedonian Denar',
  'MYR|Malaysian Ringgit',
  'MTL|Maltese Lira',
  'MUR|Mauritian Rupee',
  'MXN|Mexican Peso',
  'MAD|Moroccan Dirham',
  'ANG|Netherlands Antillean Gulden',
  'TWD|New Taiwan Dollar',
  'NZD|New Zealand Dollar',
  'NIO|Nicaraguan Cordoba Oro',
  'NGN|Nigerian Naira',
  'NOK|Norwegian Krone',
  'PKR|Pakistan Rupee',
  'PAB|Panamanian Balboa',
  'PYG|Paraguay Guarani',
  'PEN|Peruvian Nuevo Sol',
  'UYU|Peso Uruguayo',
  'PHP|Philippine Peso',
  'PLN|Polish Zloty',
  'CNY|PRC Yuan Renminbi',
  'QAR|Qatari Rial',
  'BRL|Real',
  'OMR|Rial Omani',
  'RON|Romanian Leu',
  'MVR|Rufiyaa',
  'RUR|Russian Ruble',
  'RUB|Russian Ruble',
  'SAR|Saudi Riyal',
  'RSD|Serbian Dinar',
  'SGD|Singapore Dollar',
  'SKK|Slovak Koruna',
  'SIT|Slovenian Tolar',
  'KGS|som',
  'ZAR|South African Rand',
  'LKR|Sri Lankan Rupee',
  'SEK|Swedish Krona',
  'CHF|Swiss Franc',
  'SYP|Syrian Pound',
  'THB|Thai Baht',
  'TTD|Trinidad Dollar',
  'MNT|Tugrik',
  'TND|Tunisian Dinar',
  'TRY|Turkish Lira',
  'AED|UAE Dirham',
  'UGX|Ugandan Shilling',
  'GBP|UK Pound Sterling',
  'UAH|Ukrainian Hryvnia',
  'USD|US Dollar',
  'UZS|Uzbekistan Sum',
  'VEB|Venezuelan Bolivar',
  'VND|Vietnamese Dong',
  'YER|Yemeni Rial',
  'ZWD|Zimbabwe Dollar',
];

const CULTURE_ROWS = [
  'af_ZA|ZAR|Afrikaans (South Africa)|R9,876,543.21',
  'sq_AL|ALL|Albanian (Albania)|9.876.543,21Lek',
  'ar_DZ|DZD|Arabic (Algeria)|د.ج.‏9,876,543.21',
  'ar_BH|BHD|Arabic (Bahrain)|د.ب.‏9,876,543.210',
  'ar_EG|EGP|Arabic (Egypt)|ج.م.‏9,876,543.210',
  'ar_IQ|IQD|Arabic (Iraq)|د.ع.‏9,876,543.21',
  'ar_JO|JOD|Arabic (Jordan)|د.ا.‏9,876,543.210',
  'ar_KW|KWD|Arabic (Kuwait)|د.ك.‏9,876,543.210',
  'ar_LB|LBP|Arabic (Lebanon)|ل.ل.‏9,876,543.21',
  'ar_LY|LYD|Arabic (Libya)|د.ل.‏9,876,543.21',
  'ar_MA|MAD|Arabic (Morocco)|د.م.‏9,876,543.21',
  'ar_OM|OMR|Arabic (Oman)|ر.ع.‏9,876,543.21',
  'ar_QA|QAR|Arabic (Qatar)|ر.ق.‏9,876,543.21',
  'ar_SA|SAR|Arabic (Saudi Arabia)|ر.س.‏9,876,543.21',
  'ar_SY|SYP|Arabic (Syria)|ل.س.‏9,876,543.21',
  'ar_TN|TND|Arabic (Tunisia)|د.ت.‏9,876,543.210',
  'ar_AE|AED|Arabic (U.A.E.)|9,876,543.21',
  'ar_YE|YER|Arabic (Yemen)|ر.ي.‏9,876,543.21',
  'hy_AM|AMD|Armenian (Armenia)|9,876,543.21դր.',
  'az_Cyrl_AZ|AZM|Azeri (Cyrillic, Azerbaijan)|9 876 543,21ман.',
  'az_Latn_AZ|AZM|Azeri (Latin, Azerbaijan)|9 876 543,21man.',
  'eu_ES|EUR|Basque (Basque)|9.876.543,21€',
  'be_BY|BYR|Belarusian (Belarus)|9 876 543,21р.',
  'bn_BD|BDT|Bengali/Bangla (Bangladesh)|৳ 9,876,543.21',
  'bs_Latn_BA|BAM|Bosnian (Bosnia and Herzegovina)|9.876.543,21KM',
  'bs_Cyrl_BA|BAM|Bosnian (Cyrillic) (Bosnia and Herzegovina)|9.876.543,21КМ',
  'bg_BG|BGL|Bulgarian (Bulgaria)|9,876,543.21лв',
  'ca_ES|EUR|Catalan (Catalan)|9.876.543,21€',
  'zh_HK|HKD|Chinese (Hong Kong S.A.R.)|HK$9,876,543.21',
  'zh_MO|MOP|Chinese (Macao S.A.R.)|MOP9,876,543.21',
  "zh_CN|CNY|Chinese (People's Republic of China)|￥9,876,543.21",
  'zh_SG|SGD|Chinese (Singapore)|$9,876,543.21',
  'zh_TW|TWD|Chinese (Taiwan)|NT$9,876,543.21',
  'hr_BA|BAM|Croatian (Bosnia and Herzegovina)|9.876.543,21KM',
  'hr_HR|HRK|Croatian (Croatia)|9.876.543,21kn',
  'cs_CZ|CZK|Czech (Czech Republic)|9 876 543,21Kč',
  'da_DK|DKK|Danish (Denmark)|kr9.876.543,21',
  'dv_MV|MVR|Divehi (Maldives)|9,876,543.21ރ.',
  'nl_BE|EUR|Dutch (Belgium)|€9.876.543,21',
  'nl_AN|ANG|Dutch (Netherlands Antilles)|ƒ9.876.543,21',
  'nl_NL|EUR|Dutch (Netherlands)|€9.876.543,21',
  'en_AU|AUD|English (Australia)|$9,876,543.21',
  'en_BZ|BZD|English (Belize)|BZ$9,876,543.21',
  'en_CA|CAD|English (Canada)|$9,876,543.21',
  'en_029|USD|English (Caribbean)|$9,876,543.21',
  'en_GH|GHS|English (Ghana)|₵9,876,543.21',
  'en_IE|EUR|English (Ireland)|€9,876,543.21',
  'en_JM|JMD|English (Jamaica)|J$9,876,543.21',
  'en_NZ|NZD|English (New Zealand)|$9,876,543.21',
  'en_NG|NGN|English (Nigeria)|₦9,876,543.21',
  'en_PH|PHP|English (Republic of the Philippines)|Php9,876,543.21',
  'en_ZA|ZAR|English (South Africa)|R9,876,543.21',
  'en_LK|LKR|English (Sri Lanka)|9,876,543.21Rs',
  'en_TT|TTD|English (Trinidad and Tobago)|TT$9,876,543.21',
  'en_UG|UGX|English (Uganda)|9,876,543.21USh',
  'en_GB|GBP|English (United Kingdom)|£9,876,543.21',
  'en_US|USD|English (United States)|$9,876,543.21',
  'en_ZW|ZWD|English (Zimbabwe)|Z$9,876,543.21',
  'et_EE|EEK|Estonian (Estonia)|9 876 543.21kr',
  'fo_FO|DKK|Faroese (Faroe Islands)|kr9.876.543,21',
  'fil_PH|PHP|Filipino (Philippines)|PhP9,876,543.21',
  'fi_FI|EUR|Finnish (Finland)|9 876 543,21€',
  'fr_BE|EUR|French (Belgium)|€9.876.543,21',
  'fr_CA|CAD|French (Canada)|9 876 543,21$',
  'fr_FR|EUR|French (France)|9 876 543,21€',
  'fr_PF|XPF|French (French Polynesia)|9,876,543.21Fr',
  'fr_HT|HTG|French (Haiti)|9,876,543.21G',
  'fr_LU|EUR|French (Luxembourg)|9 876 543,21€',
  'fr_MU|MUR|French (Mauritius)|Rs 9,876,543.21',
  'fr_MC|EUR|French (Principality of Monaco)|9 876 543,21€',
  "fr_CH|CHF|French (Switzerland)|SFr.9'876'543.21",
  'fy_NL|EUR|Frisian (Netherlands)|€9.876.543,21',
  'gl_ES|EUR|Galician (Galician)|9.876.543,21€',
  'ka_GE|GEL|Georgian (Georgia)|9 876 543,21Lari',
  'de_AT|EUR|German (Austria)|€9.876.543,21',
  'de_DE|EUR|German (Germany)|9.876.543,21€',
  "de_LI|CHF|German (Liechtenstein)|CHF 9'876'543.21",
  'de_LU|EUR|German (Luxembourg)|9.876.543,21€',
  "de_CH|CHF|German (Switzerland)|SFr.9'876'543.21",
  'el_GR|EUR|Greek (Greece)|9.876.543,21€',
  'gu_IN|INR|Gujarati (India)| રૂ9,876,543.21',
  'he_IL|ILS|Hebrew (Israel)|₪9,876,543.21',
  'hi_IN|INR|Hindi (India)|Rs9,876,543.21',
  'hu_HU|HUF|Hungarian (Hungary)|9 876 543,21 Ft',
  'is_IS|ISK|Icelandic (Iceland)|9.876.543kr.',
  'id_ID|IDR|Indonesian (Indonesia)|Rp9.876.543',
  'iu_Latn_CA|CAD|Inuktitut (Latin) (Canada)|$9,876,543.21',
  'ga_IE|EUR|Irish (Ireland)|€9,876,543.21',
  'it_IT|EUR|Italian (Italy)|€9.876.543,21',
  "it_CH|CHF|Italian (Switzerland)|SFr.9'876'543.21",
  'ja_JP|JPY|Japanese (Japan)|¥9,876,543',
  'kn_IN|INR|Kannada (India)|ರೂ9,876,543.21',
  'kk_KZ|KZT|Kazakh (Kazakhstan)|₸9 876 543,21',
  'sw_KE|KES|Kiswahili (Kenya)|S9,876,543.21',
  'kok_IN|INR|Konkani (India)|Rs9,876,543.21',
  'ko_KR|KRW|Korean (Korea)|₩9,876,543',
  'ky_KG|KGS|Kyrgyz (Kyrgyzstan)|9 876 543-21сом',
  'lv_LV|LVL|Latvian (Latvia)|Ls9 876 543,21',
  'lt_LT|LTL|Lithuanian (Lithuania)|9.876.543,21Lt',
  'lb_LU|EUR|Luxembourgish (Luxembourg)|9 876 543,21€',
  'mk_MK|MKD|Macedonian (Former Yugoslav Republic of Macedonia)|9.876.543,21ден.',
  'ms_BN|BND|Malay (Brunei Darussalam)|$9,876,543.21',
  'ms_MY|MYR|Malay (Malaysia)|RM9,876,543.21',
  'mt_MT|MTL|Maltese (Malta)|Lm9,876,543.21',
  'mi_NZ|NZD|Maori (New Zealand)|$9,876,543.21',
  'arn_CL|CLP|Mapudungun (Chile)|$9.876.543,21',
  'mr_IN|INR|Marathi (India)|Rs9,876,543.21',
  'moh_CA|CAD|Mohawk (Canada)|$9,876,543.21',
  'mn_MN|MNT|Mongolian (Cyrillic, Mongolia)|9 876 543,21₮',
  'ns_ZA|ZAR|Northern Sotho (South Africa)|R9,876,543.21',
  'nb_NO|NOK|Norwegian, Bokmål (Norway)|kr 9 876 543,21',
  'nn_NO|NOK|Norwegian, Nynorsk (Norway)|kr9 876 543,21',
  'fa_IR|IRR|Persian (Iran)|ريال9,876,543/21',
  'pl_PL|PLN|Polish (Poland)|9 876 543,21zł',
  'pt_BR|BRL|Portuguese (Brazil)|R$9.876.543,21',
  'pt_PT|EUR|Portuguese (Portugal)|9.876.543,21€',
  'pa_IN|INR|Punjabi (India)|ਰੁ9,876,543.21',
  'quz_BO|BOB|Quechua (Bolivia)|$b9.876.543,21',
  'quz_EC|USD|Quechua (Ecuador)|$9.876.543,21',
  'quz_PE|PEN|Quechua (Peru)|S/.9,876,543.21',
  'ro_RO|RON|Romanian (Romania)|9.876.543,21lei',
  "rm_CH|CHF|Romansh (Switzerland)|fr.9'876'543.21",
  'ru_RU|RUB|Russian (Russia)|9 876 543,21р.',
  'smn_FI|EUR|Sami (Inari) (Finland)|9 876 543,21€',
  'smj_NO|NOK|Sami (Lule) (Norway)|kr9 876 543,21',
  'smj_SE|SEK|Sami (Lule) (Sweden)|9.876.543,21kr',
  'se_FI|EUR|Sami (Northern) (Finland)|9 876 543,21€',
  'se_NO|NOK|Sami (Northern) (Norway)|kr9 876 543,21',
  'se_SE|SEK|Sami (Northern) (Sweden)|9.876.543,21kr',
  'sms_FI|EUR|Sami (Skolt) (Finland)|9 876 543,21€',
  'sma_NO|NOK|Sami (Southern) (Norway)|kr9 876 543,21',
  'sma_SE|SEK|Sami (Southern) (Sweden)|9.876.543,21kr',
  'sa_IN|INR|Sanskrit (India)|Rs9,876,543.21',
  'sr_Cyrl_BA|BAM|Serbian (Cyrillic) (Bosnia and Herzegovina)|9.876.543,21КМ',
  'sr_Cyrl_CS|RSD|Serbian (Cyrillic, Serbia)|9.876.543,21Дин.',
  'sr_Latn_BA|BAM|Serbian (Latin) (Bosnia and Herzegovina)|9.876.543,21KM',
  'sr_Latn_CS|RSD|Serbian (Latin, Serbia)|9.876.543,21Din.',
  'sk_SK|SKK|Slovak (Slovakia)|9 876 543,21Sk',
  'sl_SI|SIT|Slovenian (Slovenia)|9.876.543,21SIT',
  'es_AR|ARS|Spanish (Argentina)|$9.876.543,21',
  'es_BO|BOB|Spanish (Bolivia)|$b9.876.543,21',
  'es_CL|CLP|Spanish (Chile)|$9.876.543,21',
  'es_CO|COP|Spanish (Colombia)|$9.876.543,21',
  'es_CR|CRC|Spanish (Costa Rica)|₡9.876.543,21',
  'es_DO|DOP|Spanish (Dominican Republic)|RD$9,876,543.21',
  'es_EC|USD|Spanish (Ecuador)|$9.876.543,21',
  'es_SV|USD|Spanish (El Salvador)|$9,876,543.21',
  'es_GT|GTQ|Spanish (Guatemala)|Q9,876,543.21',
  'es_HN|HNL|Spanish (Honduras)|L.9,876,543.21',
  'es_MX|MXN|Spanish (Mexico)|$9,876,543.21',
  'es_NI|NIO|Spanish (Nicaragua)|C$9,876,543.21',
  'es_PA|PAB|Spanish (Panama)|B/.9,876,543.21',
  'es_PY|PYG|Spanish (Paraguay)|Gs9.876.543,21',
  'es_PE|PEN|Spanish (Peru)|S/.9,876,543.21',
  'es_PR|USD|Spanish (Puerto Rico)|$9,876,543.21',
  'es_ES|EUR|Spanish (Spain)|9.876.543,21€',
  'es_UY|UYU|Spanish (Uruguay)|$U9.876.543,21',
  'es_VE|VEB|Spanish (Venezuela)|Bs9.876.543,21',
  'sv_FI|EUR|Swedish (Finland)|9 876 543,21€',
  'sv_SE|SEK|Swedish (Sweden)|9.876.543,21kr',
  'syr_SY|SYP|Syriac (Syria)|ل.س.‏9,876,543.21',
  'ta_IN|INR|Tamil (India)|ரூ9,876,543.21',
  'tt_RU|RUR|Tatar (Russia)|9 876 543,21р.',
  'te_IN|INR|Telugu (India)|రూ9,876,543.21',
  'th_TH|THB|Thai (Thailand)|฿9,876,543.21',
  'tn_ZA|ZAR|Tswana (South Africa)|R9,876,543.21',
  'tr_TR|TRY|Turkish (Turkey)|9.876.543,21 TL',
  'uk_UA|UAH|Ukrainian (Ukraine)|9 876 543,21грн.',
  'ur_PK|PKR|Urdu (Islamic Republic of Pakistan)|Rs9,876,543.21',
  'uz_Cyrl_UZ|UZS|Uzbek (Cyrillic, Uzbekistan)|9 876 543,21сўм',
  "uz_Latn_UZ|UZS|Uzbek (Latin, Uzbekistan)|9 876 543su'm",
  'vi_VN|VND|Vietnamese (Vietnam)|9.876.543,21₫',
  'cy_GB|GBP|Welsh (United Kingdom)|£9,876,543.21',
  'xh_ZA|ZAR|Xhosa (South Africa)|R9,876,543.21',
  'zu_ZA|ZAR|Zulu (South Africa)|R9,876,543.21',
];

/** Every currency desktop offers, in its order. */
export const DESKTOP_CURRENCIES: readonly DesktopCurrency[] = CURRENCY_ROWS.map((row) => {
  const [iso, name] = row.split('|');
  return { iso, name };
});

/** Every culture desktop offers, by English name. */
export const DESKTOP_CULTURES: readonly DesktopCulture[] = CULTURE_ROWS.map((row) => {
  const [name, iso, englishName, sample] = row.split('|');
  return { name, iso, englishName, sample };
});

/** The cultures that use `iso`'s currency: desktop's choices of currency format for it. */
export const culturesOfCurrency = (iso: string): DesktopCulture[] => DESKTOP_CULTURES.filter((c) => c.iso === iso);

/** The culture named `name`, if desktop has it. */
export const desktopCulture = (name: string): DesktopCulture | undefined =>
  DESKTOP_CULTURES.find((c) => c.name === name);

/** A country's main culture, where desktop lists another of its cultures first. */
const MAIN_CULTURE: Record<string, string> = {
  IN: 'hi_IN',
  ES: 'es_ES',
  SE: 'sv_SE',
  NO: 'nb_NO',
  ZA: 'en_ZA',
  CL: 'es_CL',
  BO: 'es_BO',
  EC: 'es_EC',
  PE: 'es_PE',
};

/**
 * The desktop culture nearest a device's language tag ("en-GB", "en-IN"): the culture itself, else its country's main
 * culture (India's is hi_IN), else its language's home culture (fr_FR; en_US for English), else one of its language, else en_US.
 */
export function desktopCultureFor(tag: string): DesktopCulture {
  const [language = '', ...rest] = tag.split(/[-_]/);
  const country =
    rest
      .filter((p) => /^[A-Za-z]{2}$/.test(p))
      .at(-1)
      ?.toUpperCase() ?? '';
  const exact = `${language.toLowerCase()}_${country}`;
  const ofCountry = (c: DesktopCulture) => country !== '' && c.name.endsWith(`_${country}`);
  const ofLanguage = (c: DesktopCulture) => c.name.split('_')[0] === language.toLowerCase();
  return (
    desktopCulture(exact) ??
    DESKTOP_CULTURES.find((c) => ofCountry(c) && ofLanguage(c)) ??
    desktopCulture(MAIN_CULTURE[country] ?? '') ??
    DESKTOP_CULTURES.find(ofCountry) ??
    desktopCulture(language.toLowerCase() === 'en' ? 'en_US' : `${language.toLowerCase()}_${language.toUpperCase()}`) ??
    DESKTOP_CULTURES.find(ofLanguage) ??
    (desktopCulture('en_US') as DesktopCulture)
  );
}

/** A currency's main format, where desktop lists another of its cultures first. */
const MAIN_FORMAT: Record<string, string> = {
  USD: 'en_US',
  EUR: 'de_DE',
  INR: 'hi_IN',
  CHF: 'de_CH',
  ZAR: 'en_ZA',
  SEK: 'sv_SE',
  NOK: 'nb_NO',
  BOB: 'es_BO',
  CLP: 'es_CL',
  PEN: 'es_PE',
};

/**
 * The format money in `iso` starts with: the first of `near` (the phone's culture, the chosen date format) that writes
 * that currency, else the currency's main format, else desktop's first.
 */
export function currencyCultureFor(iso: string, near: readonly string[]): DesktopCulture | undefined {
  const cultures = culturesOfCurrency(iso);
  for (const name of [...near, MAIN_FORMAT[iso]]) {
    const found = cultures.find((c) => c.name === name);
    if (found) return found;
  }
  return cultures[0];
}
