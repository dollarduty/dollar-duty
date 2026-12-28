// A new-YNAB (nYNAB) budget made into a YNAB 4 budget's entities, as a budget's first full file holds them. Every
// account, category, transaction, transfer, split and schedule is written through the same field writers the screens
// use (src/engine/budget/changes/fields.ts), so each entity has the shape desktop gives it; only what those writers place one at
// a time (the order of accounts and categories) is placed here, spread evenly as desktop's renumbering would.
//
// The reading follows Actual Budget's nYNAB importer (github.com/actualbudget/actual/packages/loot-core/src/server/importers/ynab5.ts):
// the API's wrapper, deleted rows left out, the internal and credit card payment groups, and transfers whose other side
// is a split's line. Amounts stay exact (milliunits to the currency's own decimal places), never rounded to cents.
//
// What can't be carried exactly is reported, and the import is refused unless every account's cleared and uncleared
// balance, and its number of transactions, come out as the source has them, by the same calculation the budget page uses.
import type { ImportSource } from '../budget/session';
import { currencyCultureFor, DESKTOP_CULTURES, desktopCultureFor } from '../core/desktop-cultures';
import { desktopDateFormat } from '../core/desktop-locales';
import type { Rules } from '../core/math';
import { cultureForLook, lookOfCulture, NUMBER_FORMATS, type NumberLook, separatorsOf } from '../core/number-look';
import type { ImportFormats, NynabBudget } from '../core/nynab-types';
import { zipNames } from '../sync/zip';
import { looksLikeActualExport, looksLikeActualZipText, NOT_YNAB_BUT_ACTUAL } from './actual';
import { checkDates } from './import-dates';
import { checkConversion } from './nynab-check';
import type { Converted } from './nynab-report';
import { startConversion } from './nynab-source';
import {
  flagNamesOf,
  hidePayees,
  loansOf,
  targetsOf,
  writeAccounts,
  writeBudgeted,
  writeCardPayments,
  writeCategories,
  writeCategoryNotes,
  writeMonths,
  writePayeeModes,
  writePayees,
  writeSchedules,
} from './nynab-structure';
import { writeTransactions } from './nynab-transactions';
import { ImportCancelledError, type ImportProgress, type ImportStage } from './progress';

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
  const parts = name
    .replaceAll('\\', '/')
    .split('/')
    .filter(Boolean)
    .map((p) => p.toLowerCase());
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
    if (isYnab4Zip(names))
      throw new NotNynabError(`This ZIP holds a YNAB4 budget, not an nYNAB plan. ${YNAB4_GUIDANCE}`, { ynab4: true });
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
  const unwrap = (v: unknown, key: string) =>
    v && typeof v === 'object' && key in v ? (v as Record<string, unknown>)[key] : v;
  let b = unwrap(data, 'data');
  b = b && typeof b === 'object' && 'plan' in b ? unwrap(b, 'plan') : unwrap(b, 'budget');
  const lists = [
    'accounts',
    'payees',
    'category_groups',
    'categories',
    'months',
    'transactions',
    'subtransactions',
    'scheduled_transactions',
    'scheduled_subtransactions',
  ];
  if (!b || typeof b !== 'object' || lists.some((k) => !Array.isArray((b as Record<string, unknown>)[k]))) {
    throw new NotNynabError(
      'This file isn’t a whole YNAB budget. Export the plan itself (all its accounts, categories and transactions), not a list of plans or one account.',
    );
  }
  return b as NynabBudget;
}

/** The source's own name for the budget. */
export const nynabName = (b: NynabBudget) => (b.budget_name || b.name || 'Imported budget').trim();

/**
 * Whose numbers an import keeps unless told otherwise. A new YNAB plan keeps new YNAB's exactly: figures that differ from
 * the ones the person left would not be trusted. Another app's budget (Actual's) counts as YNAB 4 does.
 */
export const usualRules = (b: NynabBudget): Rules => (b.from ? 'ynab4' : 'nynab');

/** The number format and sign placement a plan is set to; null when it doesn't say. */
function nynabLook(f: NynabBudget['currency_format']): NumberLook | null {
  if (!f || f.symbol_first === undefined) return null;
  const number =
    NUMBER_FORMATS.find((n) => n === f.example_format) ??
    NUMBER_FORMATS.find(
      (n) =>
        separatorsOf(n).group === f.group_separator &&
        separatorsOf(n).decimal === f.decimal_separator &&
        !separatorsOf(n).lakh,
    );
  return number
    ? { number, placement: f.display_symbol === false ? 'hidden' : f.symbol_first ? 'before' : 'after' }
    : null;
}

/**
 * The formats to start from: the source's currency in the format nearest the device's language, and a date format
 * that writes dates as the source does, nearest that language. Undefined currency when desktop has no format for it.
 */
export function nynabFormats(
  b: NynabBudget,
  language: string,
): { formats: ImportFormats | null; currency: string; look: NumberLook | null } {
  const near = desktopCultureFor(language).name;
  // An app that names no currency (Actual, unless told one) is read in the device's own.
  const iso = b.currency_format?.iso_code ?? (b.from ? desktopCultureFor(language).iso : 'USD');
  const money = currencyCultureFor(iso, [near]);
  if (!money) return { formats: null, currency: iso, look: null };
  // How the source writes money, exactly; the culture is the nearest YNAB 4 has.
  const look = nynabLook(b.currency_format) ?? lookOfCulture(money.name);
  const currencyLocale = cultureForLook(iso, look, [near]) ?? money.name;
  const wanted = b.date_format?.format;
  const dates =
    wanted && desktopDateFormat(near) !== wanted
      ? (DESKTOP_CULTURES.find(
          (c) => c.name.split('_')[0] === near.split('_')[0] && desktopDateFormat(c.name) === wanted,
        ) ?? DESKTOP_CULTURES.find((c) => desktopDateFormat(c.name) === wanted))
      : undefined;
  return { formats: { currencyLocale, dateLocale: dates?.name ?? near }, currency: iso, look };
}

type CachedConversion = { currencyLocale: string; dateLocale: string; today: string; rules: Rules; made: Converted };
/** The last conversions by source, so a screen that converts to show the preview and the engine that writes it share one
 *  run. Every caller gets the same Converted object: treat it as read-only (writeNewBudget takes a ReadonlyMap), since a
 *  change to it would reach the next import of the same source, including the write. */
const conversionCache = new WeakMap<NynabBudget, CachedConversion[]>();

function cachedConversion(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules): Converted | null {
  return (
    conversionCache
      .get(src)
      ?.find(
        (c) =>
          c.currencyLocale === formats.currencyLocale &&
          c.dateLocale === formats.dateLocale &&
          c.today === today &&
          c.rules === rules,
      )?.made ?? null
  );
}

function rememberConversion(
  src: NynabBudget,
  formats: ImportFormats,
  today: string,
  rules: Rules,
  made: Converted,
): void {
  const kept = (conversionCache.get(src) ?? []).filter(
    (c) =>
      !(
        c.currencyLocale === formats.currencyLocale &&
        c.dateLocale === formats.dateLocale &&
        c.today === today &&
        c.rules === rules
      ),
  );
  conversionCache.set(
    src,
    [...kept, { currencyLocale: formats.currencyLocale, dateLocale: formats.dateLocale, today, rules, made }].slice(-4),
  );
}

/**
 * The YNAB 4 budget made from `src`, in `formats`, on the day `today` ("yyyy-mm-dd"). Pure: the same source, formats and
 * day always give the same entities, and a repeat call returns the cached object itself (read-only, see conversionCache).
 *
 * `rules` 'nynab' keeps new YNAB's numbers: each card's payment category becomes its Pre-YNAB Debt category, with what
 * was assigned to it, and the import is refused unless every month's Ready to Assign and every category's balance come
 * out as YNAB has them.
 */
export function nynabToBudget(
  src: NynabBudget,
  formats: ImportFormats,
  today: string,
  rules: Rules = 'ynab4',
): Converted {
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
export async function nynabToBudgetStaged(
  src: NynabBudget,
  formats: ImportFormats,
  today: string,
  rules: Rules = 'ynab4',
  options: StagedImportOptions = {},
): Promise<Converted> {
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
    const report =
      stageChanged ||
      progress.current === 0 ||
      progress.current === progress.total ||
      now - lastReport >= REPORT_EVERY_MS;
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

/** The conversion, step by step. Their order matters: a transaction teaches its payee a category, which the payee's own default then replaces. */
function* nynabToBudgetSteps(
  src: NynabBudget,
  formats: ImportFormats,
  today: string,
  rules: Rules,
): Generator<ImportProgress, Converted, void> {
  checkDates(src, today);
  const w = startConversion(src, formats, today, rules);
  writeMonths(w);
  yield* writeAccounts(w);
  const loans = loansOf(w);
  yield* writeCategories(w);
  yield* writePayees(w);
  yield* writeTransactions(w);
  const payees = writePayeeModes(w);
  const { schedules, reminders } = yield* writeSchedules(w);
  hidePayees(w);
  if (rules === 'nynab') writeCardPayments(w);
  writeCategoryNotes(w);
  const targets = targetsOf(w);
  yield* writeBudgeted(w);

  yield w.progress('checking', 0, 0);
  const checks = checkConversion(w);
  const counts = {
    accounts: w.accounts.length,
    categories: w.categoryId.size,
    payees: w.payeeByName.size,
    transactions: w.transactions.length,
    schedules,
    months: src.from?.tracking ? 0 : w.months.length,
  };
  return {
    name: nynabName(src),
    entities: w.replica.entities,
    knowledge: `A-${w.replica.knowledge.get('A') ?? 0}`,
    formats,
    targets,
    loans,
    payees,
    flagNames: flagNamesOf(w),
    linePayees: w.linePayees,
    reminders,
    report: {
      ok: w.problems.length === 0,
      problems: w.problems,
      ...checks,
      counts,
      dropped: w.dropped,
      changed: w.changed,
    },
  };
}

/**
 * What Budgets.importBudget takes for a budget in new YNAB's shape. It is converted again as the budget is made, on the
 * phone's clock, so what is written is of the day it is written.
 */
export const importSource = ({
  budget,
  formats,
  ...rest
}: {
  name: string;
  budget: NynabBudget;
  formats: ImportFormats;
  rules?: Rules;
  look?: NumberLook;
}): ImportSource => ({
  ...rest,
  contents: (today, rules) => nynabToBudget(budget, formats, today, rules),
});
