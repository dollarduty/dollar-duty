// Import Transactions as both views offer it (as YNAB 4 desktop does): a file account's transactions
// turned into the rows `{ import }` writes, with desktop's choices: the date order, Swap with Payees, Import memos, and
// each row's YNABID. Reading the file is src/engine/core/import-file.ts; what the rows do
// to the budget is src/engine/budget/changes/importing.ts.
import type { Change, ImportOutcome, ImportPlan, ImportRow } from '../budget/changes';
import { SPLIT } from '../budget/model';
import { roundAmount } from '../core/currency';
import { desktopCulture } from '../core/desktop-cultures';
import { desktopDateFormat } from '../core/desktop-locales';
import {
  accountLabel,
  type DateOrder,
  dateOf,
  decodeImportFile,
  defaultOrder,
  type ImportKind,
  importKind,
  ImportProblem,
  type RawAccount,
  readImportFile,
} from '../core/import-file';

/** Desktop's choices for one file account. */
export interface ImportChoices {
  order: DateOrder;
  /** Swap with Payees: the memo becomes the payee and the payee the memo. */
  swap: boolean;
  /** Import memos (on by default). */
  memos: boolean;
  /** Include the transactions dated before the account's start date (on by default). */
  includeBeforeStart: boolean;
}

/** Desktop swaps by itself when the file has memos but no payees. */
export function swapsByItself(a: RawAccount): boolean {
  return (
    a.transactions.length > 0 &&
    !a.transactions.some((t) => t.payee.trim()) &&
    a.transactions.some((t) => t.memo?.trim())
  );
}

/**
 * The choices desktop starts a file account with. A bank pull leaves out what is dated before the account's start
 * until the person includes it, so linking an account opened today doesn't change its starting balance.
 */
export function defaultChoices(a: RawAccount, order: DateOrder): ImportChoices {
  return { order, swap: swapsByItself(a), memos: true, includeBeforeStart: !a.fromBank };
}

/**
 * An amount as an imported transaction's YNABID carries it: the currency's decimal
 * places, groups of three with the culture's separators (read from its `sample`), and a leading "-". en_US -3300 gives
 * "-3,300.00"; de_DE "-3.300,00"; ja_JP "-3,300".
 */
export function ynabAmount(amount: number, currencyLocale: string, digits: number): string {
  const sample = desktopCulture(currencyLocale)?.sample ?? '$9,876,543.21';
  const body = sample.replace(/^[^\d]*/, '').replace(/[^\d]*$/, '');
  const group = body.charAt(1);
  const decimal = digits > 0 ? body.charAt(body.length - 3) : '';
  const fixed = Math.abs(roundAmount(amount, digits)).toFixed(digits);
  const [whole, part] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const text = part ? `${grouped}${decimal}${part}` : grouped;
  return roundAmount(amount, digits) < 0 ? `-${text}` : text;
}

/**
 * The rows `{ import }` takes from a file account, with `choices`; null when a date can't be read in the chosen order.
 * Amounts are rounded to the currency's decimal places, as desktop rounds them.
 */
export function importRows(
  a: RawAccount,
  kind: ImportKind,
  choices: ImportChoices,
  currencyLocale: string,
  digits: number,
): ImportRow[] | null {
  const counts = new Map<string, number>();
  const rows: ImportRow[] = [];
  const blank = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);
  for (const t of a.transactions) {
    const date = dateOf(t, kind, choices.order);
    if (!date) return null;
    const amount = roundAmount(t.amount, digits);
    const key = `${ynabAmount(amount, currencyLocale, digits)}:${date}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    const payee = choices.swap ? blank(t.memo) : blank(t.payee);
    const memo = choices.memos ? (choices.swap ? blank(t.payee) : blank(t.memo)) : null;
    rows.push({
      date,
      amount,
      payee: payee ?? '',
      memo,
      checkNumber: blank(t.checkNumber),
      category: blank(t.category),
      lines:
        t.lines?.map((l) => ({
          category: blank(l.category),
          memo: choices.memos ? blank(l.memo) : null,
          amount: roundAmount(l.amount, digits),
        })) ?? null,
      fitId: blank(t.fitId),
      ynabId: `YNAB:${key}:${n}`,
    });
  }
  return rows;
}

/** The plan for one file account into the budget account `accountId`. */
export function importPlan(
  a: RawAccount,
  kind: ImportKind,
  choices: ImportChoices,
  accountId: string,
  currencyLocale: string,
  digits: number,
): ImportPlan | null {
  const rows = importRows(a, kind, choices, currencyLocale, digits);
  return (
    rows && {
      accountId,
      rows,
      ofx: kind === 'ofx',
      includeBeforeStart: choices.includeBeforeStart,
      ...(a.fromBank && { fromBank: true }),
    }
  );
}

/** The change that imports `plan` (one Undo). */
export const importChange = (plan: ImportPlan): Change => ({ import: plan });

/** The change that unmatches a matched import (one Undo). */
export const unmatchChange = (id: string): Change => ({ unmatch: id });

/**
 * Desktop remembers which budget account a bank's account goes into; this keeps it
 * on the device under this key, never in the budget. Null for a file that doesn't name its account.
 */
export function rememberKey(a: Pick<RawAccount, 'fid' | 'bankAccountId'>): string | null {
  return a.bankAccountId ? `${a.fid ?? ''}|${a.bankAccountId}` : null;
}

/** How both views name a date order. */
export const DATE_ORDER_NAMES: Record<DateOrder, string> = {
  DMY: 'Day/Month/Year',
  MDY: 'Month/Day/Year',
  YMD: 'Year/Month/Day',
};

/** Each row's outcome, in the same words on both views. */
export const OUTCOME_NAMES = {
  new: 'New',
  matched: 'Matches one entered',
  already: 'Already imported',
  'before-start': 'Before account start',
  transfer: 'New transfer',
  'transfer-merged': 'Transfer, matches one imported',
} as const;

/**
 * The import's result as lines: what was imported, matched and ignored, and the starting balance
 * when it was changed. Unlike desktop, ones left out for being before the account's start are counted on their own.
 */
export function importResults(
  counts: { imported: number; matched: number; already: number; beforeStart: number },
  adjusted: boolean,
  transfers?: { transfers: number; merged: { accountId: string; name: string; count: number }[] },
): string[] {
  const lines = [
    counts.imported === 1 ? '1 transaction has been imported.' : `${counts.imported} transactions have been imported.`,
  ];
  if (transfers?.transfers === 1) lines.push('1 transfer was made.');
  else if (transfers && transfers.transfers > 1) lines.push(`${transfers.transfers} transfers were made.`);
  for (const m of transfers?.merged ?? [])
    lines.push(
      m.count === 1
        ? `1 was matched with a transaction already imported into ${m.name}.`
        : `${m.count} were matched with transactions already imported into ${m.name}.`,
    );
  if (counts.matched === 1) lines.push('1 matched a transaction you had already entered.');
  else if (counts.matched > 1) lines.push(`${counts.matched} matched transactions you had already entered.`);
  if (counts.already === 1) lines.push('1 was skipped: it was imported before.');
  else if (counts.already > 1) lines.push(`${counts.already} were skipped: they were imported before.`);
  if (counts.beforeStart === 1) lines.push('1 was left out: it is from before the account’s first day.');
  else if (counts.beforeStart > 1)
    lines.push(`${counts.beforeStart} were left out: they are from before the account’s first day.`);
  if (adjusted)
    lines.push('The starting balance was changed to make up for the ones from before the account’s first day.');
  return lines;
}

/**
 * The category a row will be imported with, as both previews show it: the budget's category (the rules' or the file's);
 * the file's name for one the budget hasn't, which goes to the front of the memo; or
 * nothing.
 */
export function importCategory(
  row: ImportRow,
  outcome: ImportOutcome,
  categories: readonly { id: string; name: string; group: string; income?: boolean }[],
): { name: string } | { missing: string } | null {
  if (!('tx' in outcome)) return null;
  const { tx } = outcome;
  if (tx.categoryId === SPLIT) return { name: `Split (${tx.lines?.length ?? 0})` };
  if (tx.categoryId) {
    const c = categories.find((x) => x.id === tx.categoryId);
    return c ? { name: c.income ? c.name : `${c.group}: ${c.name}` } : null;
  }
  const named = row.category?.trim();
  return named && tx.memo?.startsWith(`${named} - `) ? { missing: named } : null;
}

/** How a category the budget hasn't is named in the previews. */
export const missingCategory = (name: string) => `“${name}” isn't in this budget`;

/** The order the budget writes dates in (its date format), which a file's dates are read in when they allow it. */
export function budgetOrder(dateLocale: string): DateOrder {
  const f = desktopDateFormat(dateLocale).toUpperCase();
  const at = (ch: string) => f.indexOf(ch);
  return at('Y') < at('M') ? 'YMD' : at('D') < at('M') ? 'DMY' : 'MDY';
}

/** One account of a chosen file, as the import screens step through them. */
export interface FileAccount {
  fileName: string;
  kind: ImportKind;
  account: RawAccount;
  /** "CHECKING: ********1234", or "this file". */
  label: string;
}

/**
 * The accounts in the files picked, in order, each with its own transactions; and for each file that can't be read,
 * why. `digits` is the budget's decimal places.
 */
export function readFiles(
  files: readonly { name: string; bytes: Uint8Array }[],
  digits: number,
): { accounts: FileAccount[]; problems: string[] } {
  const accounts: FileAccount[] = [];
  const problems: string[] = [];
  for (const f of files) {
    const kind = importKind(f.name);
    if (!kind) {
      problems.push(`${f.name}: only QIF, OFX, QFX and CSV files can be imported.`);
      continue;
    }
    try {
      const file = readImportFile(decodeImportFile(f.bytes, kind), kind, digits);
      const found = file.accounts.filter((a) => a.transactions.length);
      if (!found.length) problems.push(`${f.name}: there are no transactions in this file.`);
      for (const a of found) accounts.push({ fileName: f.name, kind, account: a, label: accountLabel(a) });
    } catch (e) {
      problems.push(`${f.name}: ${e instanceof ImportProblem ? e.message : 'this file could not be read.'}`);
    }
  }
  return { accounts, problems };
}

/** The choices a file account starts with in a budget whose dates are written in `dateLocale`. */
export function startingChoices(a: FileAccount, dateLocale: string): ImportChoices {
  return defaultChoices(a.account, a.kind === 'ofx' ? 'MDY' : defaultOrder(a.account.orders, budgetOrder(dateLocale)));
}

/** Where both views keep the remembered accounts, on the device (one entry per budget). */
const REMEMBERED = 'dd.importAccounts';

/** The budget account a bank's account went into last time, if it is still one of `open`. */
export function rememberedAccount(
  store: Pick<Storage, 'getItem'>,
  budget: string,
  a: RawAccount,
  open: readonly string[],
): string | null {
  const key = rememberKey(a);
  if (!key) return null;
  try {
    const all = JSON.parse(store.getItem(REMEMBERED) ?? '{}') as Record<string, Record<string, string>>;
    const id = all[budget]?.[key];
    return id && open.includes(id) ? id : null;
  } catch {
    return null;
  }
}

/** Remembers which budget account a bank's account went into. */
export function rememberAccount(
  store: Pick<Storage, 'getItem' | 'setItem'>,
  budget: string,
  a: RawAccount,
  accountId: string,
): void {
  const key = rememberKey(a);
  if (!key) return;
  try {
    const all = JSON.parse(store.getItem(REMEMBERED) ?? '{}') as Record<string, Record<string, string>>;
    all[budget] = { ...all[budget], [key]: accountId };
    store.setItem(REMEMBERED, JSON.stringify(all));
  } catch {
    // Not kept (private window, storage full): the person picks the account again next time.
  }
}
