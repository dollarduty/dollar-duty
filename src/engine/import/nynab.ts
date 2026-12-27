// A new-YNAB (nYNAB) budget made into a YNAB 4 budget's entities, as a budget's first full file holds them. Every
// account, category, transaction, transfer, split and schedule is written through the same field writers the screens
// use (src/engine/budget/fields.ts), so each entity has the shape desktop gives it; only what those writers place one at
// a time (the order of accounts and categories) is placed here, spread evenly as desktop's renumbering would.
//
// The reading follows Actual Budget's nYNAB importer (github.com/actualbudget/actual/packages/loot-core/src/server/importers/ynab5.ts):
// the API's wrapper, deleted rows left out, the internal and credit card payment groups, and transfers whose other side
// is a split's line. Amounts stay exact (milliunits to the currency's own decimal places), never rounded to cents.
//
// What can't be carried exactly is reported, and the import is refused unless every account's cleared and uncleared
// balance, and its number of transactions, come out as the source has them, by the same calculation the budget page uses.
import { computeBudget, type Rules } from '../core/math';
import { decimalDigits } from '../core/currency';
import { currencyCultureFor, DESKTOP_CULTURES, desktopCulture, desktopCultureFor } from '../core/desktop-cultures';
import { desktopDateFormat } from '../core/desktop-locales';
import type { Frequency } from '../core/schedule';
import {
  isCardType,
  ACCOUNT_TYPES,
  type AccountType,
  categoryBudgetId,
  DEFERRED_INCOME,
  HIDDEN_MASTER,
  hiddenCategoryName,
  IMMEDIATE_INCOME,
  monthBudgetId,
  PRE_YNAB_DEBT_MASTER,
  preYnabDebtCategoryId,
  RESERVED_IMPORT_PAYEES,
  STARTING_BALANCE_PAYEE,
  transferPartnerId,
  transferPayeeId,
  UNCATEGORIZED,
} from '../core/schema';
import type { Target } from '../core/targets';
import { type LoanKind, type LoanTerms, onDay } from '../core/loans';
import { looksLikeActualExport, looksLikeActualZipText, NOT_YNAB_BUT_ACTUAL } from './actual';
import { type ImportProgress, ImportCancelledError, type ImportStage } from './progress';
import { nynabTarget } from './nynab-targets';
import { FIELDS } from '../budget/fields';
import { context, ensureDebtCategory, idFromSeed } from '../budget/records';
import type { Draft, Line, ScheduleDraft } from '../budget/values';
import { cultureForLook, lookOfCulture, NUMBER_FORMATS, type NumberLook, separatorsOf } from '../core/number-look';
import type { PayeeModes } from '../budget/payee-modes';
import type { ImportSource } from '../budget/types';
import { type Entity, Replica } from '../sync';
import { zipNames } from '../sync/zip';
import type { ImportFormats, NynabAccount, NynabAccountType, NynabBudget, NynabCategory, NynabCategoryGroup, NynabFlag, NynabFrequency, NynabSubtransaction, NynabTransaction } from '../core/nynab-types';

/** An account's numbers in the source and in the budget made from it, in the currency's units (12.34). */
export interface AccountCheck {
  name: string;
  source: { cleared: number; uncleared: number; transactions: number };
  ours: { cleared: number; uncleared: number; transactions: number };
  ok: boolean;
}

/**
 * One step from YNAB's Ready to Assign to the budget's Available to Budget, in the currency's units, signed as it adds
 * on the way from YNAB's figure to ours.
 * - category: a category both have, whose money differs (`name`); none in a faithful import.
 * - card-payments: what YNAB holds in its credit card payment categories, which YNAB 4 doesn't have.
 * - uncategorized: the difference in money with no category.
 * - pre-ynab-debt: the debt cards started with, which YNAB 4 keeps in Pre-YNAB Debt and YNAB keeps out of the budget.
 * - source-only: a category YNAB has and the budget doesn't (a deleted one still holding money; `name`).
 * - later-months: what YNAB has assigned in later months, which it takes from this month's Ready to Assign.
 * - card-debt: card debt YNAB keeps out of Ready to Assign (it pays it from the payment categories), worked out from
 *   YNAB's own figures and its transactions; 'source-gap' instead when the budget has no debt account to explain it.
 * - held: money held back by hand for later (Actual's), which YNAB 4 leaves in the month it is in.
 */
export interface WalkLine {
  kind: 'category' | 'card-payments' | 'uncategorized' | 'pre-ynab-debt' | 'source-only' | 'later-months' | 'card-debt' | 'source-gap' | 'held';
  amount: number;
  name?: string;
}

/**
 * How YNAB's Ready to Assign for a month becomes the budget's Available to Budget: `source` plus every line's amount is
 * `ours`. The lines are worked out from YNAB's figures and the transactions, never as the difference left over, so they
 * can fail to add up; an import whose own figures don't add up to its accounts' money is refused.
 */
export interface ReadyToAssignWalk {
  month: string;
  source: number;
  ours: number;
  lines: WalkLine[];
}

export interface ImportReport {
  /** True when every account comes out exactly as the source has it, and nothing stopped the import. */
  ok: boolean;
  /** Why the import is refused; empty when it isn't. */
  problems: string[];
  accounts: AccountCheck[];
  /** The months whose To be Budgeted differs from the source's Ready to Assign (the two apps count it differently). */
  months: { month: string; source: number; ours: number }[];
  /** The categories whose balance this month (or the source's last month before it) differs from the source's. */
  categories: { month: string; name: string; source: number; ours: number }[];
  /** YNAB's Ready to Assign walked to Available to Budget: this month (or the source's last before it) and the next. */
  walks: ReadyToAssignWalk[];
  counts: { accounts: number; categories: number; payees: number; transactions: number; schedules: number; months: number };
  /** What YNAB 4 has no place for, left out: a sentence each, with how many. */
  dropped: string[];
  /** What was carried in a way YNAB 4 can hold, but not exactly as the source has it. */
  changed: string[];
}

export interface Converted {
  /** The source's name for the budget. */
  name: string;
  entities: Map<string, Entity>;
  knowledge: string;
  formats: ImportFormats;
  report: ImportReport;
  /** The categories' targets, by the category's id here: kept beside the budget (sync/entries-file.ts), never in it. */
  targets: Record<string, Target>;
  /** The loans' details (rate, minimum payment, escrow), by the account's id here: kept beside the budget (sync/entries-file.ts), never in it. */
  loans: Record<string, LoanTerms>;
  /** How payees fill in their category, by the payee's id here, where it isn't the category last used: kept beside the budget (sync/entries-file.ts), never in it. */
  payees: PayeeModes;
  /** The schedules that only remind, by id here, from an app that has such (Actual): kept beside the budget (sync/entries-file.ts), never in it. Null from new YNAB, which enters every one. */
  reminders: string[] | null;
}

/** What a YNAB 4 budget chosen as a file to import is told, beside a button that opens Dropbox's folders (both screens). */
export const YNAB4_GUIDANCE = 'YNAB4 budgets open straight from Dropbox, so there is nothing to import.';

/** A file or API reply that isn't an nYNAB budget. `spreadsheet`: YNAB's own "Export plan" zip or one of its CSVs; `ynab4`:
 * a YNAB 4 budget folder, zipped or not; `actual`: an Actual Budget export (a zip of db.sqlite and metadata.json). */
export class NotNynabError extends Error {
  readonly spreadsheet: boolean;
  readonly ynab4: boolean;
  readonly actual: boolean;
  constructor(message: string, kind: { spreadsheet?: boolean; ynab4?: boolean; actual?: boolean } = {}) {
    super(message);
    this.spreadsheet = kind.spreadsheet ?? false;
    this.ynab4 = kind.ynab4 ?? false;
    this.actual = kind.actual ?? false;
  }
}

// YNAB's "Export plan" is a zip of two CSVs, Plan.csv and Register.csv; these are how each one starts.
const YNAB_CSV_HEADS = ['"Month","Category Group/Category"', '"Account","Flag","Date"'];
const isZip = (text: string) => text.startsWith('PK\u0003\u0004');
const isYnab4Name = (name: string) => {
  const parts = name.replaceAll('\\', '/').split('/').filter(Boolean).map((p) => p.toLowerCase());
  const base = parts.at(-1) ?? '';
  return base === 'budget.yfull' || base === 'budget.ymeta' || parts.some((p) => p.endsWith('.ynab4'));
};

/** Whether a zip's entries hold a YNAB 4 budget folder (Budget.yfull/Budget.ymeta, or a folder ending .ynab4). */
export const isYnab4Zip = (names: readonly string[]) => names.some(isYnab4Name);

/**
 * A file chosen for a new-YNAB import, read from its bytes: a YNAB 4 budget folder or zip is named as such with how to open
 * it from Dropbox, and everything else is read as an API reply or export as `parseNynab` reads it.
 */
export async function parseNynabFile(bytes: Uint8Array, name = ''): Promise<NynabBudget> {
  const base = name.replaceAll('\\', '/').split('/').at(-1)?.toLowerCase() ?? '';
  if (base.endsWith('.ynab4') || base === 'budget.yfull' || base === 'budget.ymeta') {
    throw new NotNynabError(`This is a YNAB4 budget, not an nYNAB plan. ${YNAB4_GUIDANCE}`, { ynab4: true });
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    let names: string[] = [];
    try {
      names = zipNames(bytes);
    } catch {
      // Not a readable zip: parseNynab names it as YNAB's spreadsheet export, as before.
    }
    if (looksLikeActualExport(bytes)) throw new NotNynabError(NOT_YNAB_BUT_ACTUAL, { actual: true });
    if (isYnab4Zip(names)) throw new NotNynabError(`This ZIP holds a YNAB4 budget, not an nYNAB plan. ${YNAB4_GUIDANCE}`, { ynab4: true });
  }
  return parseNynab(new TextDecoder().decode(bytes));
}

/**
 * The budget in an export: the API's reply ({ data: { plan } }, or { data: { budget } } before API v1.78), or the
 * budget alone, as exporters write it.
 */
export function parseNynab(text: string): NynabBudget {
  const head = text.replace(/^\uFEFF/, '');
  if (looksLikeActualZipText(head)) throw new NotNynabError(NOT_YNAB_BUT_ACTUAL, { actual: true });
  if (isZip(head) || YNAB_CSV_HEADS.some((h) => head.startsWith(h))) {
    throw new NotNynabError(
      'This looks like YNAB’s spreadsheet export (Export plan, a zip of two CSV files). It leaves out what an exact copy needs, such as account types, targets and scheduled transactions, so it can’t be imported. Use a YNAB access token instead.',
      { spreadsheet: true },
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new NotNynabError('This file isn’t a YNAB export: it isn’t JSON.');
  }
  const unwrap = (v: unknown, key: string) => (v && typeof v === 'object' && key in v ? (v as Record<string, unknown>)[key] : v);
  let b = unwrap(data, 'data');
  b = b && typeof b === 'object' && 'plan' in b ? unwrap(b, 'plan') : unwrap(b, 'budget');
  const lists = ['accounts', 'payees', 'category_groups', 'categories', 'months', 'transactions', 'subtransactions', 'scheduled_transactions', 'scheduled_subtransactions'];
  if (!b || typeof b !== 'object' || lists.some((k) => !Array.isArray((b as Record<string, unknown>)[k]))) {
    throw new NotNynabError('This file isn’t a whole YNAB budget. Export the plan itself (all its accounts, categories and transactions), not a list of plans or one account.');
  }
  return b as NynabBudget;
}

/** The source's own name for the budget. */
export const nynabName = (b: NynabBudget) => (b.budget_name || b.name || 'Imported budget').trim();

/** The number format and sign placement a plan is set to; null when it doesn't say. */
function nynabLook(f: NynabBudget['currency_format']): NumberLook | null {
  if (!f || f.symbol_first === undefined) return null;
  const number =
    NUMBER_FORMATS.find((n) => n === f.example_format) ??
    NUMBER_FORMATS.find((n) => separatorsOf(n).group === f.group_separator && separatorsOf(n).decimal === f.decimal_separator && !separatorsOf(n).lakh);
  return number ? { number, placement: f.display_symbol === false ? 'hidden' : f.symbol_first ? 'before' : 'after' } : null;
}

/**
 * The formats to start from: the source's currency in the format nearest the device's language, and a date format
 * that writes dates as the source does, nearest that language. Undefined currency when desktop has no format for it.
 */
export function nynabFormats(b: NynabBudget, language: string): { formats: ImportFormats | null; currency: string; look: NumberLook | null } {
  const near = desktopCultureFor(language).name;
  // An app that names no currency (Actual, unless told one) is read in the device's own.
  const iso = b.currency_format?.iso_code ?? (b.from ? desktopCultureFor(language).iso : 'USD');
  const money = currencyCultureFor(iso, [near]);
  if (!money) return { formats: null, currency: iso, look: null };
  // How the source writes money, exactly; the culture is the nearest YNAB 4 has.
  const look = nynabLook(b.currency_format) ?? lookOfCulture(money.name);
  const currencyLocale = cultureForLook(iso, look, [near]) ?? money.name;
  const wanted = b.date_format?.format;
  const dates = wanted && desktopDateFormat(near) !== wanted ? (DESKTOP_CULTURES.find((c) => c.name.split('_')[0] === near.split('_')[0] && desktopDateFormat(c.name) === wanted) ?? DESKTOP_CULTURES.find((c) => desktopDateFormat(c.name) === wanted)) : undefined;
  return { formats: { currencyLocale, dateLocale: dates?.name ?? near }, currency: iso, look };
}

const ACCOUNT_TYPE: Record<NynabAccountType, AccountType> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  creditCard: 'CreditCard',
  lineOfCredit: 'LineofCredit',
  otherAsset: 'OtherAsset',
  otherLiability: 'OtherLiability',
  mortgage: 'Mortgage',
  autoLoan: 'OtherLiability',
  studentLoan: 'OtherLiability',
  personalLoan: 'OtherLiability',
  medicalDebt: 'OtherLiability',
  otherDebt: 'OtherLiability',
};

/** An account's type here; undefined for one of YNAB's added since. */
const typeOf = (a: NynabAccount): AccountType => a.ynab4Type ?? ACCOUNT_TYPE[a.type];

const FREQUENCY: Record<NynabFrequency, Frequency> = {
  never: 'Once',
  daily: 'Daily',
  weekly: 'Weekly',
  everyOtherWeek: 'EveryOtherWeek',
  twiceAMonth: 'TwiceAMonth',
  every4Weeks: 'Every4Weeks',
  monthly: 'Monthly',
  everyOtherMonth: 'EveryOtherMonth',
  every3Months: 'Every3Months',
  every4Months: 'Every4Months',
  twiceAYear: 'TwiceAYear',
  yearly: 'Yearly',
  everyOtherYear: 'EveryOtherYear',
};

const INTERNAL_GROUP = 'Internal Master Category';
const CREDIT_CARD_GROUP = 'Credit Card Payments';
const READY_TO_ASSIGN = ['Inflow: Ready to Assign', 'Inflow: To be Budgeted', 'To be Budgeted', 'Ready to Assign'];

const INT_MAX = 2147483647;
/** Desktop's built-in master categories sit at 0, 1073741823 and 1610612735; the budget's own go after the last. */
const FIRST_OWN_MASTER = 1610612735;

const flagOf = (f: NynabFlag | undefined) => (f ? f[0].toUpperCase() + f.slice(1) : null);
const monthOf = (date: string) => date.slice(0, 7);
const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** A name made one desktop accepts: without the characters it refuses, not blank, and not one already `taken` (any case). */
function fitName(name: string, taken: Set<string>, bad: RegExp, reserved: ReadonlySet<string> = new Set()): string {
  const base = name.replace(bad, '-').trim() || 'Unnamed';
  let n = base;
  for (let i = 2; taken.has(n.toLowerCase()) || reserved.has(n.toLowerCase()); i++) n = `${base} (${i})`;
  taken.add(n.toLowerCase());
  return n;
}

/** `count` sortableIndexes from `from` to just below `to`, evenly apart, as desktop's renumbering spreads a list. */
const spread = (count: number, from: number, to: number) => Array.from({ length: count }, (_, i) => from + Math.floor((i * (to - from)) / Math.max(count, 1)));

const RESERVED_MASTERS = new Set(['income', '__internal__', '__supplementalincome__', '__primaryincome__', '__split__', '__hidden__', 'hidden categories', 'add new category...', 'pre-ynab debt']);

type CachedConversion = { currencyLocale: string; dateLocale: string; today: string; rules: Rules; made: Converted };
/** The last conversions by source, so a screen that converts to show the preview and the engine that writes it share one
 *  run. Every caller gets the same Converted object: treat it as read-only (writeNewBudget takes a ReadonlyMap), since a
 *  change to it would reach the next import of the same source, including the write. */
const conversionCache = new WeakMap<NynabBudget, CachedConversion[]>();

function cachedConversion(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules): Converted | null {
  return conversionCache.get(src)?.find((c) => c.currencyLocale === formats.currencyLocale && c.dateLocale === formats.dateLocale && c.today === today && c.rules === rules)?.made ?? null;
}

function rememberConversion(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules, made: Converted): void {
  const kept = (conversionCache.get(src) ?? []).filter((c) => !(c.currencyLocale === formats.currencyLocale && c.dateLocale === formats.dateLocale && c.today === today && c.rules === rules));
  conversionCache.set(src, [...kept, { currencyLocale: formats.currencyLocale, dateLocale: formats.dateLocale, today, rules, made }].slice(-4));
}

/**
 * The YNAB 4 budget made from `src`, in `formats`, on the day `today` ("yyyy-mm-dd"). Pure: the same source, formats and
 * day always give the same entities, and a repeat call returns the cached object itself (read-only, see conversionCache).
 *
 * `rules` 'nynab' keeps new YNAB's numbers: each card's payment category becomes its Pre-YNAB Debt category, with what
 * was assigned to it, and the import is refused unless every month's Ready to Assign and every category's balance come
 * out as YNAB has them.
 */
export function nynabToBudget(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules = 'ynab4'): Converted {
  const kept = cachedConversion(src, formats, today, rules);
  if (kept) return kept;
  const made = drain(nynabToBudgetSteps(src, formats, today, rules));
  rememberConversion(src, formats, today, rules, made);
  return made;
}

function drain(steps: Generator<ImportProgress, Converted, void>): Converted {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** How often a staged conversion gives the page a turn, and how often it reports progress to the screen (ms). */
const YIELD_EVERY_MS = 16;
const REPORT_EVERY_MS = 80;

export interface StagedImportOptions {
  /** Aborting stops before the conversion finishes; nothing is written. */
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
  /** The turn given to the page between steps; tests may pass their own. */
  yieldToMain?: () => Promise<void>;
}

/**
 * The same conversion as `nynabToBudget`, one stage at a time, giving the page a turn between batches so the screen stays
 * responsive and can cancel before the write starts. The result is cached, so the engine's own conversion before writing
 * is immediately the same output.
 */
export async function nynabToBudgetStaged(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules = 'ynab4', options: StagedImportOptions = {}): Promise<Converted> {
  const steps = nynabToBudgetSteps(src, formats, today, rules);
  const give = options.yieldToMain ?? yieldToMain;
  let lastYield = Date.now();
  let lastReport = Number.NEGATIVE_INFINITY;
  let lastStage: ImportStage | null = null;
  const check = () => {
    if (options.signal?.aborted) throw new ImportCancelledError();
  };
  for (;;) {
    check();
    const next = steps.next();
    if (next.done) {
      check();
      rememberConversion(src, formats, today, rules, next.value);
      return next.value;
    }
    const progress = next.value;
    const now = Date.now();
    const stageChanged = progress.stage !== lastStage;
    const report = stageChanged || progress.current === 0 || progress.current === progress.total || now - lastReport >= REPORT_EVERY_MS;
    if (report) {
      lastReport = now;
      options.onProgress?.(progress);
      check();
    }
    if (stageChanged || progress.stage === 'checking' || now - lastYield >= YIELD_EVERY_MS) {
      check();
      await give();
      lastYield = Date.now();
      check();
    }
    lastStage = progress.stage;
  }
}

function* nynabToBudgetSteps(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules): Generator<ImportProgress, Converted, void> {
  const problems: string[] = [];
  const dropped: string[] = [];
  const changed: string[] = [];
  /** The app the budget comes from, for the words. */
  const app = src.from?.app ?? 'YNAB';
  if (src.from) {
    dropped.push(...src.from.dropped);
    changed.push(...src.from.changed);
  }
  const digits = decimalDigits(formats.currencyLocale);
  const scale = 10 ** digits;
  if (!desktopCulture(formats.currencyLocale) || !desktopCulture(formats.dateLocale)) problems.push('YNAB4 has no such currency or date format.');
  // Another app keeps every currency in hundredths, so its amounts are looked at instead: one this format can't hold would
  // be rounded as it is written, and the figures it is checked against with it.
  const srcDigits = src.from ? null : src.currency_format?.decimal_digits;
  if (srcDigits != null && srcDigits !== digits) problems.push(`The budget's money has ${plural(srcDigits, 'decimal place')}, and the format chosen has ${digits}. Choose a format of the budget's own currency.`);
  /** Milliunits as the currency's amount (12.34). */
  const money = (m: number) => m / 1000;
  /** Milliunits in the currency's smallest units, as the budget's calculation counts them. */
  const units = (m: number) => Math.round((m * scale) / 1000);

  if (src.from) {
    const amounts = [
      ...[...src.transactions, ...src.subtransactions, ...src.scheduled_transactions].map((t) => t.amount),
      ...src.months.flatMap((m) => m.categories.map((k) => k.budgeted)),
      ...Object.values(src.from.held),
    ];
    const finer = amounts.filter((m) => (m * scale) % 1000 !== 0).length;
    if (finer) problems.push(`${plural(finer, 'amount')} can’t be written in this number format, which has ${digits ? plural(digits, 'decimal place') : 'no decimal places'}. Choose a number format with more.`);
  }

  const live = <T extends { deleted?: boolean }>(xs: T[] | undefined) => (xs ?? []).filter((x) => !x.deleted);
  const accounts = live(src.accounts);
  const groups = live(src.category_groups);
  const categories = live(src.categories);
  const inOrder = (a: NynabTransaction, b: NynabTransaction) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
  const exported = live(src.transactions);
  const charges = accounts.flatMap((a) => loanCharges(a, exported.filter((t) => t.account_id === a.id), scale));
  const transactions = [...exported, ...charges].sort(inOrder);
  for (const a of accounts) {
    const n = charges.filter((t) => t.account_id === a.id).length;
    if (n) changed.push(`${plural(n, 'transaction')} for the interest and escrow YNAB charged on ${a.name}, which its export leaves out of the account’s transactions.`);
  }
  const subs = live(src.subtransactions);
  const months = live(src.months).sort((a, b) => (a.month < b.month ? -1 : 1));
  const scheduled = live(src.scheduled_transactions);

  // Master categories and categories, in the source's order. The internal group is YNAB 4's own; credit card payment
  // categories have no place in YNAB 4, whose credit card payments are plain transfers.
  const groupById = new Map(src.category_groups.map((g) => [g.id, g]));
  const internal = groups.find((g) => g.name === INTERNAL_GROUP);
  const creditCards = src.from ? undefined : groups.find((g) => g.name === CREDIT_CARD_GROUP);
  const readyToAssign = new Set(src.categories.filter((c) => c.category_group_id === internal?.id && READY_TO_ASSIGN.includes(c.name)).map((c) => c.id));
  // YNAB's own Hidden Categories group is empty (a hidden category keeps its group and says hidden); YNAB 4 has its own
  // Hidden Categories, so an empty copy would only be a stray group named “Hidden Categories (2)”.
  const emptyOwnGroup = (g: NynabCategoryGroup) => g.internal === true && !categories.some((c) => c.category_group_id === g.id);
  const own = groups.filter((g) => g !== internal && g !== creditCards && !emptyOwnGroup(g));
  const masterNames = new Set<string>();
  // Each group's place in YNAB's order, Credit Card Payments' too: on new YNAB's rules its categories go to Pre-YNAB Debt,
  // which then takes that place rather than desktop's default, first.
  const ordered = groups.filter((g) => g !== internal && !emptyOwnGroup(g));
  // The first slot is left empty: a new group goes before the first one, which needs room after desktop's built-in ones.
  const slots = spread(ordered.length + 1, FIRST_OWN_MASTER + 1, INT_MAX).slice(1);
  const masterIndex = own.map((g) => slots[ordered.indexOf(g)]);
  const ownGroupIds = new Set(own.map((g) => g.id));
  const categoryTotal = categories.filter((c) => ownGroupIds.has(c.category_group_id)).length;
  const overallTotal = accounts.length + categoryTotal + src.payees.length + transactions.length + scheduled.length + months.length;
  let overallDone = 0;
  const progress = (stage: ImportStage, current: number, total: number): ImportProgress => ({ stage, current, total, overallCurrent: overallDone + current, overallTotal });

  const replica = new Replica({ device: 'A' });
  const write = (id: string, e: Partial<Entity> & { entityType?: string }) => replica.write(id, e);

  // The budget's settings and Hidden Categories, as Create New Budget writes them.
  write('A2', { entityType: 'budgetMetaData', currencyISOSymbol: null, currencyLocale: formats.currencyLocale, dateLocale: formats.dateLocale, budgetType: 'Personal', strictBudget: 'TRUE' });
  write(HIDDEN_MASTER, { entityType: 'masterCategory', name: 'Hidden Categories', type: 'OUTFLOW', deleteable: false, sortableIndex: -1073741824, expanded: true });

  // The months: every month of the source and of its transactions, and the 13 either side of this one desktop keeps.
  const thisMonth = monthOf(today);
  const monthKeys = [...months.map((m) => monthOf(m.month)), ...transactions.map((t) => monthOf(t.date)), addMonths(thisMonth, -13), addMonths(thisMonth, 13)].sort();
  for (let m = monthKeys[0]; m <= monthKeys[monthKeys.length - 1]; m = addMonths(m, 1)) write(monthBudgetId(m), { entityType: 'monthlyBudget', month: `${m}-01` });

  // Accounts, in the source's order, with their transfer payees; a closed one is hidden, as YNAB 4 closes one.
  const accountId = new Map<string, string>();
  const accountNames = new Set<string>();
  const accountIndex = spread(accounts.length, 0, INT_MAX);
  // What each account held as reconciled: its reconciled transactions, in milliunits, the balance YNAB 4 keeps as the last reconciled one.
  const reconciledSum = new Map<string, number>();
  for (const t of transactions) if (t.cleared === 'reconciled') reconciledSum.set(t.account_id, (reconciledSum.get(t.account_id) ?? 0) + t.amount);
  yield progress('accounts', 0, accounts.length);
  let accountsDone = 0;
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i];
    const id = a.id.toUpperCase();
    // YNAB's last reconciliation, kept as YNAB 4 keeps one: the day (yyyy-mm-dd) and the reconciled balance.
    const reconciled = a.last_reconciled_at && /^\d{4}-\d{2}-\d{2}/.test(a.last_reconciled_at) ? { lastReconciledDate: a.last_reconciled_at.slice(0, 10), lastReconciledBalance: money(reconciledSum.get(a.id) ?? 0) } : { lastReconciledBalance: 0, lastReconciledDate: null };
    accountId.set(a.id, id);
    const name = fitName(a.name, accountNames, /`/g);
    if (name !== a.name.trim()) changed.push(`Account “${a.name}” is named “${name}”.`);
    write(id, { entityType: 'account', accountName: name, accountType: typeOf(a) ?? (a.on_budget ? 'Checking' : 'OtherAsset'), onBudget: a.on_budget, hidden: a.closed, note: a.note?.trim() || null, sortableIndex: accountIndex[i], lastEnteredCheckNumber: -1, ...reconciled, isTombstone: false });
    write(transferPayeeId(id), { entityType: 'payee', name: `Transfer : ${name}`, enabled: !a.closed, autoFillCategoryId: null, autoFillAmount: 0, autoFillMemo: null, targetAccountId: id, isTombstone: false });
    accountsDone++;
    yield progress('accounts', accountsDone, accounts.length);
  }
  overallDone += accounts.length;
  // Loan details, kept beside the budget: YNAB 4 has no place for them.
  const loans: Record<string, LoanTerms> = {};
  for (const a of accounts) {
    const id = accountId.get(a.id);
    const terms = id ? nynabLoan(a) : null;
    if (id && terms) loans[id] = terms;
  }

  const categoryId = new Map<string, string>();
  const categoryName = new Map<string, string>();
  const hidden: { id: string; name: string }[] = [];
  yield progress('categories', 0, categoryTotal);
  let categoriesDone = 0;
  for (let i = 0; i < own.length; i++) {
    const g = own[i];
    const masterId = idFromSeed(`nynab/group/${g.id}`);
    const master = fitName(g.name, masterNames, /[:`]/g, RESERVED_MASTERS);
    write(masterId, { entityType: 'masterCategory', name: master, type: 'OUTFLOW', deleteable: true, expanded: true, sortableIndex: masterIndex[i], isTombstone: false, ...(g.note?.trim() && { note: g.note.trim() }) });
    const mine = categories.filter((c) => c.category_group_id === g.id);
    const names = new Set<string>();
    const shown = mine.filter((c) => !c.hidden && !g.hidden);
    const index = spread(shown.length, 0, INT_MAX);
    for (const c of mine) {
      const id = idFromSeed(`nynab/category/${c.id}`);
      const name = fitName(c.name, names, /[:`]/g);
      categoryId.set(c.id, id);
      categoryName.set(c.id, `${master}: ${name}`);
      const at = shown.indexOf(c);
      if (at >= 0) write(id, { entityType: 'category', name, type: 'OUTFLOW', masterCategoryId: masterId, sortableIndex: index[at], isTombstone: false });
      else hidden.push({ id, name: hiddenCategoryName(master, name, masterId) });
      categoriesDone++;
      yield progress('categories', categoriesDone, categoryTotal);
    }
    // A hidden group is a deleted master category whose categories are in Hidden Categories, as YNAB 4 hides one.
    if (g.hidden) write(masterId, { isTombstone: true });
  }
  overallDone += categoryTotal;
  const hiddenIndex = spread(hidden.length, 0, INT_MAX);
  hidden.forEach((h, i) => {
    write(h.id, { entityType: 'category', name: h.name, type: 'OUTFLOW', masterCategoryId: HIDDEN_MASTER, sortableIndex: hiddenIndex[i], isTombstone: false });
  });

  // Payees, by name: YNAB 4 tells payees apart by name alone.
  const payeeId = new Map<string, string>();
  const payeeByName = new Map<string, string>();
  yield progress('payees', 0, src.payees.length);
  let payeesDone = 0;
  for (const p of src.payees) {
    payeesDone++;
    yield progress('payees', payeesDone, src.payees.length);
    if (p.transfer_account_id) continue;
    const name = p.name.trim();
    if (!name) continue;
    const known = payeeByName.get(name.toLowerCase());
    if (known) {
      payeeId.set(p.id, known);
      continue;
    }
    if (p.deleted) continue;
    const id = idFromSeed(`nynab/payee/${p.id}`);
    payeeByName.set(name.toLowerCase(), id);
    payeeId.set(p.id, id);
    write(id, { entityType: 'payee', name, enabled: !RESERVED_IMPORT_PAYEES.has(name), autoFillCategoryId: null, autoFillAmount: 0, autoFillMemo: null, targetAccountId: null, isTombstone: false });
  }
  overallDone += src.payees.length;
  const payeeNames = new Map(src.payees.filter((p) => !p.transfer_account_id).map((p) => [p.id, p.name.trim()]));
  if (charges.length) payeeNames.set(INTEREST_PAYEE, INTEREST_PAYEE);
  const payeeOf = (id: string | null | undefined): Draft['payee'] => {
    if (!id) return null;
    const name = payeeNames.get(id);
    if (!name) return null;
    // A deleted payee still named by a transaction is made by the writer from its name.
    return { id: payeeId.get(id) ?? null, name };
  };
  const locations = live(src.payee_locations).length;
  if (locations) dropped.push(`${plural(locations, 'payee location')}.`);

  const c = context(replica, 'nynab');
  const accountType = new Map(accounts.map((a) => [a.id, typeOf(a)]));
  const onBudget = new Map(accounts.map((a) => [a.id, a.on_budget]));
  const groupOfCategory = new Map(src.categories.map((x) => [x.id, x.category_group_id]));
  let leftUncategorized = 0;
  /** A source category as the budget's: Ready to Assign is YNAB 4's income for this month; one with no place is none. */
  const categoryOf = (id: string | null | undefined): string | null => {
    if (!id) return null;
    if (readyToAssign.has(id)) return IMMEDIATE_INCOME;
    if (id === src.from?.nextMonthIncome) return DEFERRED_INCOME;
    const mine = categoryId.get(id);
    if (mine) return mine;
    const g = groupById.get(groupOfCategory.get(id) ?? '');
    if (g && g !== internal) leftUncategorized++;
    return null;
  };

  // Transfers. Each pair is written once, from its first side; the writer makes the other. A split's transfer line names
  // its other side (or that side names the line); one that names neither is matched as Actual's importer matches
  // them, by accounts, date, amount and memo.
  yield progress('transactions', 0, transactions.length);
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const subById = new Map(subs.map((s) => [s.id, s]));
  const subsOf = new Map<string, NynabSubtransaction[]>();
  for (const s of subs) subsOf.set(s.transaction_id, [...(subsOf.get(s.transaction_id) ?? []), s]);
  const lineOther = new Map<string, NynabTransaction>();
  const consumed = new Set<string>();
  for (const t of transactions) {
    const line = t.transfer_transaction_id ? subById.get(t.transfer_transaction_id) : undefined;
    if (line?.transfer_account_id === t.account_id) lineOther.set(line.id, t);
  }
  for (const s of subs) {
    if (!s.transfer_account_id || lineOther.has(s.id)) continue;
    const other = s.transfer_transaction_id ? txById.get(s.transfer_transaction_id) : undefined;
    if (other?.account_id === s.transfer_account_id) lineOther.set(s.id, other);
  }
  const taken = new Set([...lineOther.values()].map((t) => t.id));
  const orphanTx = transactions.filter((t) => t.transfer_account_id && !taken.has(t.id) && !(t.transfer_transaction_id && txById.has(t.transfer_transaction_id)));
  for (const s of subs) {
    if (!s.transfer_account_id || lineOther.has(s.id)) continue;
    const parent = txById.get(s.transaction_id);
    if (!parent) continue;
    const fits = orphanTx.filter((t) => !taken.has(t.id) && t.account_id === s.transfer_account_id && t.transfer_account_id === parent.account_id && t.date === parent.date && t.amount === -s.amount);
    const match = fits.find((t) => (t.memo ?? '') === (s.memo ?? '')) ?? fits[0];
    if (match) {
      lineOther.set(s.id, match);
      taken.add(match.id);
    }
  }
  for (const t of lineOther.values()) consumed.add(t.id);

  let unmatched = 0;
  let memos = 0;
  let linePayees = 0;
  let flagNames = 0;
  /** The other side's own state, which the writer can't know: cleared, approved and flagged as the source has it. */
  const sideState = (id: string, t: NynabTransaction) => {
    const patch: Partial<Entity> = {};
    const cleared = t.cleared === 'reconciled' ? 'Reconciled' : t.cleared === 'cleared' ? 'Cleared' : 'Uncleared';
    const e = c.live(id);
    if (!e) return;
    if (e.cleared !== cleared) patch.cleared = cleared;
    // One the bank or an app brought in, still to be approved: YNAB 4 marks a row for review only when its source is
    // Imported. (Once approved it stays as entered by hand, so a bank file imported later can still match it.)
    if (!t.approved) Object.assign(patch, { accepted: false, ...(t.import_id && { source: 'Imported' }) });
    if (flagOf(t.flag_color) !== (e.flag ?? null)) patch.flag = flagOf(t.flag_color);
    if (t.import_id?.startsWith('YNAB:')) Object.assign(patch, { YNABID: t.import_id, importedPayee: t.import_payee_name_original?.trim() || null });
    if (Object.keys(patch).length) write(id, patch);
  };

  let transactionsDone = 0;
  for (const t of transactions) {
    transactionsDone++;
    yield progress('transactions', transactionsDone, transactions.length);
    if (consumed.has(t.id)) continue;
    if (t.flag_name?.trim()) flagNames++;
    const id = t.id.toUpperCase();
    const account = accountId.get(t.account_id);
    if (!account) {
      problems.push(`A transaction on ${t.date} is in an account the budget doesn’t have.`);
      continue;
    }
    const lines = subsOf.get(t.id) ?? [];
    const draft: Draft = { accountId: account, transferAccountId: null, date: t.date, amount: money(t.amount), payee: payeeOf(t.payee_id), categoryId: null, memo: t.memo ?? '', cleared: t.cleared !== 'uncleared', ...(t.cleared === 'reconciled' && { reconciled: true as const }), flag: flagOf(t.flag_color) };
    let partner: NynabTransaction | undefined;
    if (lines.length) {
      draft.lines = lines.map((s): Line => {
        if (s.payee_id && s.payee_id !== t.payee_id) linePayees++;
        const other = lineOther.get(s.id);
        if (s.transfer_account_id && !other) unmatched++;
        const to = other && accountId.get(other.account_id);
        // A transfer line keeps a category only when the money leaves the budget, as YNAB 4 keeps one.
        const keeps = onBudget.get(t.account_id) && !(other && onBudget.get(other.account_id));
        return { id: null, categoryId: keeps ? categoryOf(s.category_id) : null, amount: money(s.amount), memo: s.memo ?? '', ...(to && { transferAccountId: to }) };
      });
    } else if (t.transfer_account_id) {
      partner = t.transfer_transaction_id ? txById.get(t.transfer_transaction_id) : undefined;
      if (partner && partner.account_id === t.transfer_account_id && !consumed.has(partner.id)) {
        draft.transferAccountId = accountId.get(partner.account_id) ?? null;
        draft.categoryId = categoryOf(onBudget.get(t.account_id) ? t.category_id : partner.category_id);
        consumed.add(partner.id);
        if ((partner.memo ?? '').trim() !== (t.memo ?? '').trim()) memos++;
      } else {
        partner = undefined;
        unmatched++;
      }
    } else {
      draft.categoryId = onBudget.get(t.account_id) ? categoryOf(t.category_id) : null;
      // A debt the account started with: YNAB 4 keeps it in the account's Pre-YNAB Debt category, out of the budget. Another
      // app that took it from the budget as income below zero (Actual) keeps it so, or its months wouldn't come out the same.
      const type = accountType.get(t.account_id);
      if (!src.from && type && !ACCOUNT_TYPES[type].asset && onBudget.get(t.account_id) && t.amount < 0 && draft.payee?.name === STARTING_BALANCE_PAYEE && (draft.categoryId === null || draft.categoryId === IMMEDIATE_INCOME)) draft.categoryId = preYnabDebtCategoryId(account);
    }
    const why = FIELDS.tx.write(c, id, draft);
    if (why) {
      problems.push(`The transaction of ${t.date} couldn’t be made: ${why}.`);
      continue;
    }
    sideState(id, t);
    if (partner) sideState(transferPartnerId(id), partner);
    const written = (c.live(id)?.subTransactions as Entity[] | null | undefined) ?? [];
    lines.forEach((s, i) => {
      const other = lineOther.get(s.id);
      const otherId = written[i]?.transferTransactionId;
      if (other && typeof otherId === 'string') sideState(otherId, other);
    });
  }
  if (unmatched) changed.push(`${plural(unmatched, 'transfer')} whose other side isn’t in the export came in as plain transactions.`);
  if (memos) changed.push(`${plural(memos, 'transfer')} had a different memo on each side; YNAB4 keeps one memo for both, the first side’s.`);
  if (linePayees) dropped.push(`Payees of ${plural(linePayees, 'split line')} (YNAB4’s split lines have no payee of their own).`);
  if (flagNames) dropped.push(`Flag names on ${plural(flagNames, 'transaction')} (their colours are kept).`);
  overallDone += transactions.length;

  // What each payee fills in. The transactions just written taught each its last category, as desktop's saves do; YNAB's
  // own default, where it gives one, is what the person sees there, so it wins. Always one category, or none, is kept
  // beside the budget: YNAB 4 has no place for it.
  const payeeModes: PayeeModes = {};
  for (const p of src.payees) {
    const id = payeeId.get(p.id);
    // Of payees with one name, which come in as one, the first says.
    if (id !== idFromSeed(`nynab/payee/${p.id}`) || p.deleted || RESERVED_IMPORT_PAYEES.has(p.name.trim())) continue;
    const chosen = p.default_category_id ?? '';
    const category = readyToAssign.has(chosen) ? IMMEDIATE_INCOME : categoryId.get(chosen);
    if (p.categorization === 'none') payeeModes[id] = { mode: 'none' };
    else if (category) {
      if (p.categorization === 'fixed') payeeModes[id] = { mode: 'fixed', categoryId: category };
      if (c.live(id)?.autoFillCategoryId !== category) write(id, { autoFillCategoryId: category });
    }
  }

  // Scheduled transactions, from their next date.
  const scheduledSubs = live(src.scheduled_subtransactions);
  let schedules = 0;
  const reminders: string[] | null = src.from ? [] : null;
  yield progress('scheduled', 0, scheduled.length);
  let scheduledDone = 0;
  for (const s of scheduled) {
    scheduledDone++;
    yield progress('scheduled', scheduledDone, scheduled.length);
    const account = accountId.get(s.account_id);
    if (!account) continue;
    const lines = scheduledSubs.filter((x) => x.scheduled_transaction_id === s.id);
    const to = s.transfer_account_id ? accountId.get(s.transfer_account_id) : undefined;
    const draft: ScheduleDraft = {
      accountId: account,
      transferAccountId: to ?? null,
      date: s.date_next,
      amount: money(s.amount),
      payee: to ? null : payeeOf(s.payee_id),
      categoryId: onBudget.get(s.account_id) ? categoryOf(s.category_id) : null,
      memo: s.memo ?? '',
      flag: flagOf(s.flag_color),
      frequency: FREQUENCY[s.frequency] ?? 'Once',
      ...(lines.length && { lines: lines.map((l): Line => ({ id: null, categoryId: categoryOf(l.category_id), amount: money(l.amount), memo: l.memo ?? '', ...(l.transfer_account_id && accountId.get(l.transfer_account_id) && { transferAccountId: accountId.get(l.transfer_account_id) }) })) }),
    };
    const id = idFromSeed(`nynab/scheduled/${s.id}`);
    const why = FIELDS.schedule.write(c, id, draft);
    if (why) changed.push(`A scheduled transaction from ${s.date_next} was left out: ${why}.`);
    else {
      schedules++;
      if (s.remind) reminders?.push(id);
    }
  }
  overallDone += scheduled.length;

  // Under new YNAB's rules each card's (and line of credit's) payment category is its Pre-YNAB Debt category, made for every card.
  const paymentCategory = new Map<string, string>();
  const cardByName = new Map<string, string[]>();
  for (const a of accounts) if (isCredit(a)) cardByName.set(a.name, [...(cardByName.get(a.name) ?? []), a.id]);
  /** The id a payment category has here on new YNAB's rules, by its card's name; undefined when no one card has it. */
  const paymentIdOf = (k: NynabCategory): string | undefined => {
    const card = k.category_group_id === creditCards?.id ? cardByName.get(k.name) : undefined;
    const id = card?.length === 1 ? accountId.get(card[0]) : undefined;
    return id && preYnabDebtCategoryId(id);
  };
  if (rules === 'nynab') {
    for (const a of accounts) {
      const id = accountId.get(a.id);
      if (!id || !isCredit(a)) continue;
      const why = ensureDebtCategory(c, id);
      if (why) problems.push(`The payment category of ${a.name} couldn’t be made: ${why}.`);
    }
    for (const k of categories) {
      const id = paymentIdOf(k);
      if (id) {
        paymentCategory.set(k.id, id);
        categoryName.set(k.id, `${CREDIT_CARD_GROUP}: ${k.name}`);
      }
    }
    // The group and its cards in YNAB's order: the group where Credit Card Payments is, the cards as it lists them.
    if (creditCards && c.live(PRE_YNAB_DEBT_MASTER)) {
      write(PRE_YNAB_DEBT_MASTER, { sortableIndex: slots[ordered.indexOf(creditCards)] });
      const cards = [...new Set(categories.filter((k) => k.category_group_id === creditCards.id).map((k) => paymentCategory.get(k.id)).filter((id): id is string => !!id && !!c.live(id)))];
      const rest = [...replica.entities.values()].filter((e) => e.entityType === 'category' && !e.isTombstone && e.masterCategoryId === PRE_YNAB_DEBT_MASTER && !cards.includes(e.entityId)).map((e) => e.entityId);
      const at = spread(cards.length + rest.length, 0, INT_MAX);
      for (const [i, id] of [...cards, ...rest].entries()) write(id, { sortableIndex: at[i] });
    }
  }

  // Each category's own note, as YNAB 4 keeps one. A card payment category's
  // comes across only where that category is one, on new YNAB's rules.
  let cardNotes = 0;
  for (const k of categories) {
    if (!k.note?.trim()) continue;
    const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
    if (id) FIELDS.categoryNote.write(c, id, k.note);
    else if (k.category_group_id === creditCards?.id) cardNotes++;
  }
  if (cardNotes) dropped.push(`Notes of ${plural(cardNotes, 'credit card payment category', 'credit card payment categories')}: they need nYNAB’s numbers.`);

  // A card payment category's target is marked as one, and comes across only on new YNAB's rules, where that category is one.
  const targets: Record<string, Target> = {};
  let lostTargets = 0;
  let cardTargets = 0;
  for (const k of categories) {
    const t = nynabTarget(k);
    if (!t) continue;
    const id = categoryId.get(k.id);
    const payment = paymentIdOf(k);
    if (id) targets[id] = t;
    else if (payment && rules !== 'nynab') lostTargets++;
    else if (payment) targets[payment] = { ...t, cardPayment: true };
    else if (k.category_group_id === creditCards?.id) cardTargets++;
  }
  if (lostTargets) dropped.push(`Targets of ${plural(lostTargets, 'credit card payment category', 'credit card payment categories')}: they need nYNAB’s numbers.`);
  if (cardTargets) dropped.push(`Targets of ${plural(cardTargets, 'credit card payment category', 'credit card payment categories')} that match no one card.`);

  // What was budgeted, month by month, and each month's note.
  let creditCardBudgeted = 0;
  yield progress('months', 0, months.length);
  let monthsDone = 0;
  for (const m of months) {
    monthsDone++;
    yield progress('months', monthsDone, months.length);
    const month = monthOf(m.month);
    if (m.note?.trim()) FIELDS.note.write(c, monthBudgetId(month), m.note);
    for (const k of m.categories) {
      const kept = k.overspending ? categoryId.get(k.id) : undefined;
      if (kept && k.overspending) FIELDS.overspending.write(c, categoryBudgetId(month, kept), k.overspending);
      if (!k.budgeted) continue;
      const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
      if (id) FIELDS.budgeted.write(c, categoryBudgetId(month, id), money(k.budgeted));
      else if (k.category_group_id === creditCards?.id) creditCardBudgeted++;
    }
  }
  overallDone += months.length;
  if (creditCardBudgeted) dropped.push(`Amounts budgeted to credit card payment categories in ${plural(creditCardBudgeted, 'category-month')} (YNAB4 has no such categories).`);
  if (leftUncategorized) changed.push(`${plural(leftUncategorized, 'transaction')} on a category YNAB4 can’t have (a credit card payment or deleted category) came in uncategorized.`);

  // The check: the budget's own calculation over what was made, against the source.
  yield progress('checking', 0, 0);
  const entities = replica.entities;
  const numbers = computeBudget(entities.values(), digits, thisMonth, rules);
  if (numbers.irregular.length) problems.push(`${plural(numbers.irregular.length, 'amount')} can’t be written in the currency's ${plural(digits, 'decimal place')}.`);
  const count = new Map<string, number>();
  for (const e of entities.values()) if (e.entityType === 'transaction' && !e.isTombstone) count.set(String(e.accountId), (count.get(String(e.accountId)) ?? 0) + 1);
  const sourceCount = new Map<string, number>();
  for (const t of transactions) sourceCount.set(t.account_id, (sourceCount.get(t.account_id) ?? 0) + 1);
  const checks: AccountCheck[] = accounts.map((a) => {
    // biome-ignore lint/style/noNonNullAssertion: every account was given an id above
    const id = accountId.get(a.id)!;
    const n = numbers.accounts.get(id) ?? { cleared: 0, uncleared: 0 };
    const source = { cleared: units(a.cleared_balance), uncleared: units(a.uncleared_balance), transactions: sourceCount.get(a.id) ?? 0 };
    const ours = { cleared: n.cleared, uncleared: n.uncleared, transactions: count.get(id) ?? 0 };
    const ok = source.cleared === ours.cleared && source.uncleared === ours.uncleared && source.transactions === ours.transactions;
    return { name: String(entities.get(id)?.accountName ?? a.name), source: { ...source, cleared: source.cleared / scale, uncleared: source.uncleared / scale }, ours: { ...ours, cleared: ours.cleared / scale, uncleared: ours.uncleared / scale }, ok };
  });
  const wrong = checks.filter((a) => !a.ok);
  if (wrong.length) problems.push(`${plural(wrong.length, 'account')} wouldn’t come out as ${app} has ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.map((a) => a.name).join(', ')}.`);

  const ours = new Map(numbers.months.map((m) => [m.month, m]));
  /** What the source's screen takes from a month for later ones: what they have assigned, up to what the month has
   * (math-nynab.ts, laterAssigned). Actual takes nothing. */
  const takenForLater = (m: (typeof months)[number]) => {
    if (src.from) return 0;
    const later = months.filter((x) => x.month > m.month).reduce((n, x) => n + x.categories.reduce((t, k) => t + units(k.budgeted), 0), 0);
    return Math.min(later, Math.max(0, units(m.to_be_budgeted)));
  };
  /** The figure on the source's screen: YNAB's API gives Ready to Assign before later months' assignments come off. */
  const onScreen = (m: (typeof months)[number]) => units(m.to_be_budgeted) - takenForLater(m);
  const monthDiffs = months.flatMap((m) => {
    const mine = ours.get(monthOf(m.month));
    // New YNAB's rules are checked against the API's own figure, which `available` is too.
    const s = rules === 'nynab' ? units(m.to_be_budgeted) : onScreen(m);
    return mine && mine.available !== s ? [{ month: monthOf(m.month), source: s / scale, ours: mine.available / scale }] : [];
  });
  const last = [...months].reverse().find((m) => monthOf(m.month) <= thisMonth);
  const diffsIn = (m: (typeof months)[number]) =>
    m.categories.flatMap((k: NynabCategory) => {
      const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
      const mine = id && ours.get(monthOf(m.month))?.categories.get(id);
      const s = units(k.balance);
      return mine && mine.balance !== s ? [{ month: monthOf(m.month), name: categoryName.get(k.id) ?? k.name, source: s / scale, ours: mine.balance / scale }] : [];
    });
  // YNAB 4's rules: the month shown. New YNAB's: every month, which must all match.
  const categoryDiffs = rules === 'nynab' ? months.flatMap(diffsIn) : last ? diffsIn(last) : [];
  if (rules === 'nynab' && (monthDiffs.length || categoryDiffs.length)) {
    const wrongMonths = new Set([...monthDiffs, ...categoryDiffs].map((d) => d.month));
    problems.push(`The budget’s numbers wouldn’t come out as YNAB has them in ${plural(wrongMonths.size, 'month')} (${[...wrongMonths].sort().join(', ')}).`);
  }

  // Ready to Assign walked to Available to Budget. The budget's own figures must add up to its accounts' money as the
  // source has it (Available to Budget plus every category's money is what the budget accounts hold, in YNAB 4's
  // calculation); a month where they don't is refused. YNAB's own figures, against the same money, give what it keeps
  // out of Ready to Assign: its card debt.
  const uncategorizedSource = new Set(src.categories.filter((k) => k.category_group_id === internal?.id && k.name === 'Uncategorized').map((k) => k.id));
  const debtAccounts = accounts.filter((a) => a.on_budget && !ACCOUNT_TYPES[typeOf(a)]?.asset);
  const sourceMoney = (month: string) => transactions.reduce((n, t) => (onBudget.get(t.account_id) && monthOf(t.date) <= month ? n + units(t.amount) : n), 0);
  const nameOfOurs = new Map([...categoryId].map(([k, id]) => [id, categoryName.get(k) ?? id]));
  /** Months another app's import can't answer for: it is refused. */
  const unlike = new Set<string>();
  const walkOf = (m: (typeof months)[number]): { walk: ReadyToAssignWalk; gap: number } | null => {
    const month = monthOf(m.month);
    const mine = ours.get(month);
    if (!mine) return null;
    const lines: (WalkLine & { units: number })[] = [];
    const add = (kind: WalkLine['kind'], n: number, name?: string) => n && lines.push({ kind, units: n, amount: 0, ...(name && { name }) });
    let sourceTotal = 0;
    let cards = 0;
    let uncategorized = 0;
    const listed = new Set<string>();
    for (const k of m.categories) {
      if (readyToAssign.has(k.id)) continue;
      const s = units(k.balance);
      sourceTotal += s;
      const id = categoryId.get(k.id);
      if (id) listed.add(id);
      if (id) add('category', s - (mine.categories.get(id)?.balance ?? 0), categoryName.get(k.id) ?? k.name);
      else if (k.category_group_id === creditCards?.id) cards += s;
      else if (uncategorizedSource.has(k.id)) uncategorized += s;
      else add('source-only', s, k.name);
    }
    let preYnab = 0;
    for (const [id, c] of mine.categories) {
      if (id.startsWith(preYnabDebtCategoryId(''))) preYnab += c.balance;
      // A category of the budget's that YNAB's month doesn't list, holding money.
      else if (id !== UNCATEGORIZED && !listed.has(id)) add('category', -c.balance, nameOfOurs.get(id) ?? String(entities.get(id)?.name ?? id));
    }
    add('card-payments', cards);
    add('uncategorized', uncategorized + units(src.from?.uncategorized[month] ?? 0) - (mine.categories.get(UNCATEGORIZED)?.balance ?? 0));
    add('held', units(src.from?.held[month] ?? 0));
    add('pre-ynab-debt', -preYnab);
    add('later-months', takenForLater(m));
    const money = sourceMoney(month);
    const keptOut = units(m.to_be_budgeted) + sourceTotal - money;
    // Actual doesn't keep card debt out of its To Budget.
    if (!src.from) add(debtAccounts.length ? 'card-debt' : 'source-gap', -keptOut);
    // What the budget's own figures leave unaccounted for: nothing, in YNAB 4's calculation over the source's money.
    // Income for next month is in neither figure until then.
    const gap = mine.available + mine.totalCategoryBalance + mine.deferredIncomeFromThisMonth - money;
    // Another app's figures, but for what the lines name, must be this budget's.
    if (src.from) {
      const explained = lines.reduce((n, l) => n + l.units, 0);
      if (lines.some((l) => l.kind === 'category') || mine.available - units(m.to_be_budgeted) !== explained) unlike.add(month);
    }
    return { walk: { month, source: onScreen(m) / scale, ours: mine.available / scale, lines: lines.map(({ units: n, ...l }) => ({ ...l, amount: n / scale })) }, gap };
  };
  // The walk explains YNAB 4's figures against YNAB's; under new YNAB's rules the figures are YNAB's own.
  const walked = rules === 'nynab' ? [] : months.map(walkOf).filter((w) => w !== null);
  const unbalanced = walked.filter((w) => w.gap !== 0);
  if (unbalanced.length) problems.push(`The budget’s figures don’t add up to the money in its accounts in ${plural(unbalanced.length, 'month')} (${unbalanced.map((w) => w.walk.month).join(', ')}).`);
  if (unlike.size) problems.push(`The budget’s numbers wouldn’t come out as ${app} has them in ${plural(unlike.size, 'month')} (${[...unlike].sort().join(', ')}).`);
  const shownFrom = src.from?.tracking ? -1 : last ? walked.findIndex((w) => w.walk.month === monthOf(last.month)) : -1;
  const walks = shownFrom < 0 ? [] : walked.slice(shownFrom, shownFrom + 2).map((w) => w.walk);

  const knowledge = `A-${replica.knowledge.get('A') ?? 0}`;
  return {
    name: nynabName(src),
    entities,
    knowledge,
    formats,
    targets,
    loans,
    payees: payeeModes,
    reminders,
    report: {
      ok: problems.length === 0,
      problems,
      accounts: checks,
      // A tracking budget has no such figures to set beside these.
      months: src.from?.tracking ? [] : monthDiffs,
      categories: src.from?.tracking ? [] : categoryDiffs,
      walks,
      counts: { accounts: accounts.length, categories: categoryId.size, payees: payeeByName.size, transactions: transactions.length, schedules, months: src.from?.tracking ? 0 : months.length },
      dropped,
      changed,
    },
  };
}

/** An account new YNAB gives a payment category: a credit card or a line of credit, on budget. */
const isCredit = (a: NynabAccount) => a.on_budget && isCardType(typeOf(a));

const LOAN_KIND: Partial<Record<NynabAccountType, LoanKind>> = { mortgage: 'mortgage', autoLoan: 'auto', studentLoan: 'student', personalLoan: 'personal', medicalDebt: 'medical', otherDebt: 'other' };

/** An account's loan details as new YNAB keeps them, in Dollar Duty's terms; null when it has none. */
export function nynabLoan(a: NynabAccount): LoanTerms | null {
  const by = (d: Record<string, number> | null | undefined, unit: number) => Object.fromEntries(Object.entries(d ?? {}).map(([day, v]) => [day.slice(0, 10), v / unit]));
  const rates = by(a.debt_interest_rates, 1000);
  const payments = by(a.debt_minimum_payments, 1000);
  const escrow = by(a.debt_escrow_amounts, 1000);
  if (!Object.keys(rates).length && !Object.keys(payments).length && !Object.keys(escrow).length) return null;
  return { kind: LOAN_KIND[a.type] ?? 'other', rates, payments, escrow };
}

/** The payee of the charges made for a loan's interest, standing for its own id in the source too. */
const INTEREST_PAYEE = 'Interest';

/**
 * The interest and escrow new YNAB charges a loan, as transactions: its API counts them in the account's balance and gives
 * no transaction for them. YNAB charges them as each payment comes in: a twelfth of the yearly rate on what is owed then,
 * rounded, and the escrow, never more than the payment. The API gives only the total; on the DD Eval plan's three loans
 * this comes to it exactly for one and a cent under for two, so a remainder of up to a cent a payment goes on the last
 * charge. When it is further out (a rate changed since, say), one charge for the whole of it is dated the last
 * transaction. None when the balance already adds up, or is out some way interest can't explain: the import's own check
 * then refuses the account.
 */
export function loanCharges(a: NynabAccount, own: NynabTransaction[], scale: number): NynabTransaction[] {
  const terms = LOAN_KIND[a.type] && !a.on_budget ? nynabLoan(a) : null;
  if (!terms || !own.length) return [];
  type Cleared = 'cleared' | 'uncleared';
  const stateOf = (t: NynabTransaction): Cleared => (t.cleared === 'uncleared' ? 'uncleared' : 'cleared');
  const sum = (ts: NynabTransaction[], state: Cleared) => ts.reduce((n, t) => (stateOf(t) === state ? n + t.amount : n), 0);
  const missing = { cleared: a.cleared_balance - sum(own, 'cleared'), uncleared: a.uncleared_balance - sum(own, 'uncleared') };
  if ((!missing.cleared && !missing.uncleared) || missing.cleared > 0 || missing.uncleared > 0) return [];

  const charge = (of: NynabTransaction, amount: number, cleared: Cleared): NynabTransaction => ({
    id: idFromSeed(`nynab/interest/${cleared}/${of.id}`),
    date: of.date,
    amount,
    memo: Object.keys(terms.escrow).length ? 'Interest and escrow' : null,
    cleared,
    approved: true,
    account_id: a.id,
    payee_id: INTEREST_PAYEE,
    deleted: false,
  });
  // A day's charges before its payments: a loan that starts the day of its first payment owes it all then.
  const days = [...own].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.amount - y.amount));
  const made: NynabTransaction[] = [];
  let owed = 0;
  for (const t of days) {
    if (t.amount > 0 && owed > 0 && t.transfer_account_id) {
      const interest = (Math.round((owed * scale * onDay(terms.rates, t.date)) / 1200 / 1000) * 1000) / scale;
      const due = Math.min(t.amount, interest + Math.round(onDay(terms.escrow, t.date) * 1000));
      if (due > 0) made.push(charge(t, -due, stateOf(t)));
      owed += due;
    }
    owed -= t.amount;
  }
  // Rounding differs from YNAB's by up to a cent a payment: the last charge of each state takes what is over.
  const settled = (['cleared', 'uncleared'] as const).every((state) => {
    const mine = made.filter((t) => t.cleared === state);
    const over = missing[state] - sum(mine, state);
    if (Math.abs(over) > (mine.length * 1000) / scale) return false;
    const last = mine[mine.length - 1];
    if (last) last.amount += over;
    return true;
  });
  if (settled) return made;
  return (['cleared', 'uncleared'] as const).flatMap((state) => (missing[state] ? [charge(days[days.length - 1], missing[state], state)] : []));
}

/**
 * What Budgets.importBudget takes for a budget in new YNAB's shape. It is converted again as the budget is made, on the
 * phone's clock, so what is written is of the day it is written.
 */
export const importSource = ({ budget, formats, ...rest }: { name: string; budget: NynabBudget; formats: ImportFormats; rules?: Rules; look?: NumberLook }): ImportSource => ({
  ...rest,
  contents: (today, rules) => nynabToBudget(budget, formats, today, rules),
});
