// Desktop's File → Export: CSV of the register and the budget (ExporterCSV), the budget
// alone, or QIF, one file per account (ExporterQIF). The files come out as desktop writes them, byte for byte where
// the data allows, from the budget the next sync will leave (this phone's waiting changes included). Nothing here
// writes to the budget.
import { decimalDigits, desktopCurrencySymbol, roundAmount } from '../../core/currency';
import { desktopAmountFormat, desktopDateFormat } from '../../core/desktop-locales';
import { type FlagNames, liveFlagNames } from '../../core/flag-names';
import { computeBudget, type MonthNumbers, type Rules } from '../../core/math';
import { DEFERRED_INCOME, IMMEDIATE_INCOME, SPLIT } from '../../core/schema';
import { chosenLook, lookOfCulture, separatorsOf } from '../../core/number-look';
import type { Entity } from '../../sync';
import { type Log, fold } from '../changes';
import {
  categoryDisplayName,
  type KeptForSearch,
  type LinePayees,
  linePayeesOf,
  parseSearch,
  runSearch,
  type Searchable,
  searchables,
  searchContext,
} from '../view';

export interface ExportFile {
  name: string;
  /** The media type the file is shared as. */
  type: string;
  text: string;
}

export type ExportKind = 'csv' | 'qif' | 'budget-csv';

/** "Export current register view only": the register shown ('all' for every account) and its search. */
export interface ExportView {
  register: string;
  /** The account's name, or "All Accounts", for the QIF file's name. */
  name: string;
  query: string;
  /** The register's Dates, yyyy-mm, first and last; none for All Dates. */
  months?: { from: string; to: string };
  /** Only these transactions: the register's selected rows (the web's Export N Transactions), as one Register file. */
  ids?: string[];
}

const REGISTER_COLUMNS = [
  'Account',
  'Flag',
  'Check Number',
  'Date',
  'Payee',
  'Category',
  'Master Category',
  'Sub Category',
  'Memo',
  'Outflow',
  'Inflow',
  'Cleared',
  'Running Balance',
];
const BUDGET_COLUMNS = [
  'Month',
  'Category',
  'Master Category',
  'Sub Category',
  'Budgeted',
  'Outflows',
  'Category Balance',
];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const BOM = '﻿';

/** In double quotes, quotes doubled; nothing for none. */
export const quote = (s: string | null | undefined) => (s == null ? '' : `"${s.replaceAll('"', '""')}"`);

/** The time as an export's file name has it: "2026-10-26 233 PM", on the phone's clock. */
export function fileTimestamp(at: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const h = at.getHours();
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${h % 12 || 12}${p(at.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The characters a file name can't hold become "-". */
const cleanFilename = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-');

/** An ISO date in a desktop format such as "DD/MM/YYYY". */
const formatDate = (iso: string, format: string) => {
  const [y, m, d] = iso.split('-');
  return format.replace('YYYY', y).replace('MM', m).replace('DD', d);
};

/**
 * Amounts as desktop writes them for the budget's currency:
 * no thousands separator, the currency's decimal places and separator, a leading minus, the symbol on its side.
 */
export function amountWriter(locale: string, symbol: string, decimalSeparator: string, symbolRight: boolean) {
  const digits = decimalDigits(locale);
  return (amount: number) => {
    const n = roundAmount(amount, digits);
    const [whole, fraction] = Math.abs(n).toFixed(digits).split('.');
    const number = fraction ? `${whole}${decimalSeparator}${fraction}` : whole;
    const sign = n < 0 ? '-' : '';
    return symbolRight ? `${sign}${number}${symbol}` : `${sign}${symbol}${number}`;
  };
}

/** The budget as an exporter reads it: its entities, accounts in order, and each account's transactions in desktop's order. */
function readForExport(synced: ReadonlyMap<string, Entity>, log: Log) {
  const all = [...fold(synced, log).entities.values()];
  const live = all.filter((e) => !e.isTombstone);
  const byId = new Map(live.map((e) => [e.entityId, e]));
  const meta = live.find((e) => e.entityType === 'budgetMetaData');
  const currencyLocale = String(meta?.currencyLocale ?? 'en_US');
  const dateLocale = String(meta?.dateLocale ?? 'en_US');
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  // context.accounts: every account, closed ones too, in the sidebar's order.
  const accounts = live.filter((e) => e.entityType === 'account').sort(byIndex);
  const items = searchables(live);
  const entityOf = new Map(live.filter((e) => e.entityType === 'transaction').map((e) => [e.entityId, e]));
  return { all, live, byId, meta, currencyLocale, dateLocale, accounts, items, entityOf };
}

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const CLEARED_RANK = { Uncleared: 0, Cleared: 1, Reconciled: 2 } as const;

/**
 * An account's transactions in desktop's order: oldest day first; within a day
 * the larger amount, then check number, payee, category and memo in natural order, then reconciled before cleared
 * before uncleared. The running balance adds them up in this order.
 */
function accountOrder(a: Searchable, b: Searchable): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.amount !== b.amount) return a.amount < b.amount ? 1 : -1;
  return (
    natural.compare(a.check ?? '', b.check ?? '') ||
    natural.compare(a.payee ?? '', b.payee ?? '') ||
    natural.compare(a.category ?? '', b.category ?? '') ||
    natural.compare(a.memo ?? '', b.memo ?? '') ||
    CLEARED_RANK[b.cleared] - CLEARED_RANK[a.cleared]
  );
}

/** Each account's transactions in desktop's order, and every transaction's running balance in its account. */
function registers(accounts: Entity[], items: Searchable[], digits: number) {
  const byAccount = new Map<string, Searchable[]>(accounts.map((a) => [a.entityId, []]));
  for (const t of items) byAccount.get(t.accountId)?.push(t);
  const running = new Map<string, number>();
  for (const rows of byAccount.values()) {
    rows.sort(accountOrder);
    let balance = 0;
    for (const t of rows) {
      balance = roundAmount(balance + t.amount, digits);
      running.set(t.id, balance);
    }
  }
  return { byAccount, running };
}

/** The transactions a register view shows: its account's (or every account's) in its Dates that its search finds. */
function inView(
  items: Searchable[],
  view: ExportView,
  live: Entity[],
  dateLocale: string,
  decimalComma: boolean,
  today: string,
  flagNames?: FlagNames,
  linePayees?: LinePayees,
): Set<string> {
  const { months } = view;
  const inMonths = (date: string) => !months || (date.slice(0, 7) >= months.from && date.slice(0, 7) <= months.to);
  const picked = view.ids ? new Set(view.ids) : null;
  const shown = items.filter(
    (t) =>
      (view.register === 'all' || t.accountId === view.register) && inMonths(t.date) && (!picked || picked.has(t.id)),
  );
  const { amounts } = runSearch(
    parseSearch(view.query, searchContext(live, dateLocale, decimalComma, today, flagNames, linePayees)),
    shown,
  );
  return new Set(amounts.keys());
}

/**
 * Desktop's export of the budget at `name`, as the files it writes: 'csv' the register and the budget, 'budget-csv'
 * the budget alone, 'qif' each account (or the view's) in its own file. `at` is the phone's clock, for the names.
 */
export function exportBudget(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  name: string,
  kind: ExportKind,
  at: Date,
  view?: ExportView,
  { rules = 'ynab4', formats, flags, lines }: KeptForSearch = {},
): ExportFile[] {
  const r = readForExport(synced, log);
  const digits = decimalDigits(r.currencyLocale);
  const stamp = fileTimestamp(at);
  const today = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const { byAccount, running } = registers(r.accounts, r.items, digits);
  const keep = view
    ? inView(
        r.items,
        view,
        r.live,
        r.dateLocale,
        separatorsOf((chosenLook(formats, r.currencyLocale) ?? lookOfCulture(r.currencyLocale)).number).decimal === ',',
        today,
        liveFlagNames(flags),
        linePayeesOf(r.all, lines),
      )
    : null;
  const accountRows = (id: string) => (byAccount.get(id) ?? []).filter((t) => !keep || keep.has(t.id));

  if (kind === 'qif') {
    const write = (rows: Searchable[], account: string) => ({
      name: `${name}-${cleanFilename(account)} as of ${stamp}.qif`,
      type: 'application/qif',
      text: qif(rows, r),
    });
    if (view) {
      const accounts = view.register === 'all' ? r.accounts : r.accounts.filter((a) => a.entityId === view.register);
      return [
        write(
          accounts.flatMap((a) => accountRows(a.entityId)),
          view.name,
        ),
      ];
    }
    return r.accounts.map((a) => write(accountRows(a.entityId), String(a.accountName ?? '')));
  }

  const { decimalSeparator, symbolRight } = desktopAmountFormat(r.currencyLocale);
  const money = amountWriter(
    r.currencyLocale,
    desktopCurrencySymbol(r.currencyLocale, (r.meta?.currencyISOSymbol as string | null | undefined) ?? null),
    decimalSeparator,
    symbolRight,
  );
  // A tab where the currency writes a decimal comma.
  const sep = decimalSeparator === ',' ? '\t' : ',';
  const files: ExportFile[] = [];
  if (kind === 'csv') {
    const lines = [REGISTER_COLUMNS.map(quote).join(sep)];
    const dateFormat = desktopDateFormat(r.dateLocale);
    for (const a of r.accounts)
      for (const t of accountRows(a.entityId))
        lines.push(
          ...registerLines(t, String(a.accountName ?? ''), running.get(t.id) ?? 0, r.byId, dateFormat, money, sep),
        );
    files.push({ name: `${name} as of ${stamp}-Register.csv`, type: 'text/csv', text: `${BOM}${lines.join('\n')}\n` });
  }
  // Selected rows go out as their register file alone.
  if (!view?.ids)
    files.push({
      name: `${name} as of ${stamp}-Budget.csv`,
      type: 'text/csv',
      text: `${BOM}${budgetCsv(r.live, r.byId, digits, money, sep, rules)}`,
    });
  return files;
}

/** ExporterCSV's Master Category and Sub Category for a category: its master's name and its own, quoted. */
function categoryColumns(
  byId: ReadonlyMap<string, Entity>,
  id: string | null,
): { exportName: string; master: string; sub: string } {
  const display = categoryDisplayName(byId, id);
  if (!display) return { exportName: '', master: '', sub: '' };
  // The displayName with its first ": " closed up.
  const exportName = quote(display.replace(': ', ':'));
  if (id === IMMEDIATE_INCOME || id === DEFERRED_INCOME) {
    const [master, sub] = display.split(': ');
    return { exportName, master: quote(master), sub: quote(sub) };
  }
  const c = byId.get(String(id));
  return {
    exportName,
    master: quote(String(byId.get(String(c?.masterCategoryId))?.name ?? '')),
    sub: quote(String(c?.name ?? '')),
  };
}

/** writeTransactionToFile: one line, or a split's lines, each "(Split 1/2)" in its memo and its account's running balance. */
function registerLines(
  t: Searchable,
  account: string,
  runningBalance: number,
  byId: ReadonlyMap<string, Entity>,
  dateFormat: string,
  money: (n: number) => string,
  sep: string,
): string[] {
  const row = (payee: string | null, categoryId: string | null, memo: string | null, amount: number) => {
    const { exportName, master, sub } = categoryColumns(byId, categoryId);
    return [
      quote(account),
      t.flag ?? '',
      t.check ?? '',
      formatDate(t.date, dateFormat),
      quote(payee),
      exportName,
      master,
      sub,
      quote(memo),
      money(amount < 0 ? -amount : 0),
      money(amount > 0 ? amount : 0),
      t.cleared[0],
      money(runningBalance),
    ].join(sep);
  };
  const entity = byId.get(t.id);
  if (!t.lines) return [row(t.payee, (entity?.categoryId as string | null | undefined) || null, t.memo, t.amount)];
  const parts = ((entity?.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone);
  return t.lines.map((line, i) => {
    let memo = `(Split ${i + 1}/${t.lines?.length}) `;
    if (line.memo) memo += t.memo ? `${line.memo} / ${t.memo}` : line.memo;
    else if (t.memo) memo += t.memo;
    const payee = line.transfer ? `${t.payee ?? ''} / ${line.transfer}` : t.payee;
    return row(payee, (parts[i]?.categoryId as string | null | undefined) || null, memo, line.amount);
  });
}

/**
 * parseMonthlyBudgetList: from the first month with data to the last, each master category's categories in order,
 * a blank line after each month. Desktop's master categories are the budget's own, the hidden one included.
 */
function budgetCsv(
  live: Entity[],
  byId: ReadonlyMap<string, Entity>,
  digits: number,
  money: (n: number) => string,
  sep: string,
  rules: Rules,
): string {
  const { months } = computeBudget(live, digits, undefined, rules);
  const hasData = (m: MonthNumbers) =>
    m.deferredIncomeFromPreviousMonth !== 0 ||
    m.supplementalIncome !== 0 ||
    m.totalBudgeted !== 0 ||
    m.totalSpent !== 0;
  const first = months.findIndex(hasData);
  const last = months.length - 1 - [...months].reverse().findIndex(hasData);
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const masters = live.filter((e) => e.entityType === 'masterCategory').sort(byIndex);
  const categories = masters.flatMap((m) =>
    live.filter((c) => c.entityType === 'category' && c.masterCategoryId === m.entityId).sort(byIndex),
  );
  const unit = (n: number) => n / 10 ** digits;
  const lines = [BUDGET_COLUMNS.map(quote).join(sep)];
  if (first >= 0) {
    for (const m of months.slice(first, last + 1)) {
      const [y, mm] = m.month.split('-').map(Number);
      for (const c of categories) {
        const n = m.categories.get(c.entityId);
        const { exportName, master, sub } = categoryColumns(byId, c.entityId);
        lines.push(
          [
            quote(`${MONTHS[mm - 1]} ${y}`),
            exportName,
            master,
            sub,
            money(unit(n?.budgeted ?? 0)),
            money(unit(n?.spent ?? 0)),
            money(unit(n?.balance ?? 0)),
          ].join(sep),
        );
      }
      lines.push('');
    }
  }
  return `${lines.join('\n')}\n`;
}

/** ExporterQIF.saveAccount: "!Type:Bank", then each transaction, a split with its lines. */
function qif(rows: Searchable[], r: ReturnType<typeof readForExport>): string {
  // The day before the month only where the budget writes it so; every other order is day first.
  const format = desktopDateFormat(r.dateLocale).startsWith('M') ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
  const digits = decimalDigits(r.currencyLocale);
  // Its own CurrencyFormatter: no symbol, no thousands separator, a decimal point.
  const amount = amountWriter(r.currencyLocale, '', '.', false);
  const out = ['!Type:Bank'];
  for (const t of rows) {
    const e = r.entityOf.get(t.id);
    out.push(
      `D${formatDate(t.date, format)}`,
      `T${amount(t.amount)}`,
      `P${t.payee ?? ''}`,
      `M${t.memo ?? ''}`,
      `N${t.check ?? ''}`,
    );
    if (t.cleared === 'Cleared') out.push('Cc');
    if (t.cleared === 'Reconciled') out.push('CR');
    const categoryId = (e?.categoryId as string | null | undefined) || null;
    if (categoryId === SPLIT) out.push('LSplit Transaction');
    else {
      const display = categoryDisplayName(r.byId, categoryId);
      if (display) out.push(`L${display.replace(': ', ':')}`);
    }
    if (t.lines) {
      const parts = ((e?.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone);
      t.lines.forEach((line, i) => {
        const display = categoryDisplayName(r.byId, (parts[i]?.categoryId as string | null | undefined) || null);
        // A line takes its outflow's sign when the split is money out, its inflow when money in.
        const value = t.amount < 0 ? -(line.amount < 0 ? -line.amount : 0) : line.amount > 0 ? line.amount : 0;
        out.push(
          `S${display ? display.replace(': ', ':') : ''}`,
          `E${line.memo ?? ''}`,
          `$${amount(roundAmount(value, digits))}`,
        );
      });
    }
    out.push('^');
  }
  return `${out.join('\n')}\n`;
}
