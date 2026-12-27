// Read-only reading of an Actual Budget export: a zip holding db.sqlite and metadata.json, either at the zip root or
// together in one folder (github.com/actualbudget/actual/packages/loot-core/src/server/cloud-storage.ts exportBuffer / importBuffer;
// github.com/actualbudget/actual/packages/desktop-client/src/components/modals/manager/ImportActualModal.tsx). Nothing is converted or
// written; the result is the plain data described in actual-types.ts.
import { readZip } from '../sync/zip';
import type {
  ActualAccount,
  ActualBudget,
  ActualBudgetedAmount,
  ActualBufferedMonth,
  ActualCategory,
  ActualCategoryGroup,
  ActualPayee,
  ActualPreferences,
  ActualRecurrence,
  ActualSchedule,
  ActualSplit,
  ActualTransaction,
} from './actual-types';
import { readSqliteTables, type SqliteValue, SqliteError } from './sqlite';

/** What `parseNynab` says of an Actual Budget export, which import-file.ts reads before it gets there. */
export const NOT_YNAB_BUT_ACTUAL = 'This is an Actual Budget export (a zip of db.sqlite and metadata.json), not a YNAB plan.';

/** A file or database that isn't an Actual Budget export (or is a damaged one). */
export class NotActualError extends Error {}

const decode = new TextDecoder();

/** Whether `bytes` is a zip whose entries include db.sqlite and metadata.json in the same folder, as Actual exports. */
export function looksLikeActualExport(bytes: Uint8Array): boolean {
  return actualDirOf(zipEntryNames(bytes)) !== null;
}

/** The text-decoded form of `looksLikeActualExport`, for callers that already hold a file's text (parseNynab). */
export function looksLikeActualZipText(text: string): boolean {
  return text.startsWith('PK\u0003\u0004') && text.includes('db.sqlite') && text.includes('metadata.json');
}

/**
 * Read an Actual Budget export into plain data. Does not convert, write or change anything. Throws NotActualError when
 * the bytes aren't an Actual export (missing files, not SQLite, missing Actual tables) or it can't be read.
 */
export async function parseActualExport(bytes: Uint8Array): Promise<ActualBudget> {
  let entries: Awaited<ReturnType<typeof readZip>>;
  try {
    entries = await readZip(bytes);
  } catch (e) {
    const why = e instanceof Error && e.message ? `: ${e.message}` : '';
    throw new NotActualError(`This isn’t an Actual Budget export: it can’t be opened as a zip file${why}.`);
  }
  const names = entries.map((e) => e.name);
  const dir = actualDirOf(names);
  if (dir === null) {
    throw new NotActualError('This isn’t an Actual Budget export: the zip doesn’t contain db.sqlite and metadata.json together.');
  }
  const metaEntry = entries.find((e) => e.name === `${dir}metadata.json`);
  const dbEntry = entries.find((e) => e.name === `${dir}db.sqlite`);
  if (!metaEntry || !dbEntry) throw new NotActualError('This isn’t an Actual Budget export: db.sqlite or metadata.json is missing.');

  let metadata: unknown;
  try {
    metadata = JSON.parse(decode.decode(metaEntry.data));
  } catch {
    throw new NotActualError('The Actual Budget export’s metadata.json is damaged.');
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new NotActualError('The Actual Budget export’s metadata.json is damaged.');
  }
  const meta = metadata as Record<string, unknown>;
  const metaName = typeof meta.budgetName === 'string' ? meta.budgetName.trim() : '';
  const name = metaName || 'Imported budget';

  let tables: ReturnType<typeof readSqliteTables>;
  try {
    tables = readSqliteTables(
      dbEntry.data,
      new Set([
        'accounts',
        'categories',
        'category_groups',
        'payees',
        'transactions',
        'payee_mapping',
        'category_mapping',
        'preferences',
        'zero_budgets',
        'reflect_budgets',
        'zero_budget_months',
        'notes',
        'rules',
        'schedules',
        'schedules_next_date',
        'payee_locations',
      ]),
    );
  } catch (e) {
    if (e instanceof SqliteError) throw new NotActualError(`The Actual Budget export’s db.sqlite couldn’t be read: ${e.message}.`);
    throw e;
  }
  const rows = (table: string): Record<string, SqliteValue>[] => tables.get(table)?.rows ?? [];
  const requireTable = (table: string): Record<string, SqliteValue>[] => {
    const found = tables.get(table);
    if (!found) throw new NotActualError(`This isn’t an Actual Budget database: it has no ${table} table.`);
    return found.rows;
  };
  const accountRows = requireTable('accounts');
  const categoryRows = requireTable('categories');
  const groupRows = requireTable('category_groups');
  const payeeRows = requireTable('payees');
  const transactionRows = requireTable('transactions');

  // Preferences (id/value pairs), as Actual stores its synced settings in the preferences table.
  const prefs = new Map<string, string>();
  for (const row of rows('preferences')) {
    const id = str(row.id);
    if (id) prefs.set(id, text(row.value));
  }
  const budgetType = prefs.get('budgetType') === 'tracking' ? 'tracking' : 'envelope';
  const currencyValue = prefs.get('defaultCurrencyCode');
  const numberFormat = prefs.get('numberFormat');
  const dateFormat = prefs.get('dateFormat');
  const preferences: ActualPreferences = {
    budgetType,
    currencyCode: currencyValue ? currencyValue : null,
    numberFormat: numberFormat ? numberFormat : null,
    dateFormat: dateFormat ? dateFormat : null,
    hideFraction: prefs.get('hideFraction') === 'true',
  };

  // Accounts.
  const accounts: ActualAccount[] = [];
  const accountIds = new Set<string>();
  for (const row of accountRows) {
    if (bool(row.tombstone)) continue;
    const id = str(row.id);
    if (!id) continue;
    accountIds.add(id);
    accounts.push({
      id,
      name: text(row.name),
      offBudget: bool(row.offbudget),
      closed: bool(row.closed),
      sortOrder: numberOrNull(row.sort_order),
      lastReconciled: str(row.last_reconciled),
    });
  }
  accounts.sort((a, b) => bySort(a.sortOrder, b.sortOrder) || byText(a.name, b.name) || byText(a.id, b.id));

  // Category groups and categories.
  const categoryGroups: ActualCategoryGroup[] = [];
  for (const row of groupRows) {
    if (bool(row.tombstone)) continue;
    const id = str(row.id);
    if (!id) continue;
    categoryGroups.push({
      id,
      name: text(row.name),
      isIncome: bool(row.is_income),
      hidden: bool(row.hidden),
      sortOrder: numberOrNull(row.sort_order),
    });
  }
  categoryGroups.sort(
    (a, b) => Number(a.isIncome) - Number(b.isIncome) || bySort(a.sortOrder, b.sortOrder) || byText(a.id, b.id),
  );

  const categoryMapping = new Map<string, string>();
  for (const row of rows('category_mapping')) {
    const id = str(row.id);
    const target = str(row.transferId);
    if (id && target) categoryMapping.set(id, target);
  }
  const categories: ActualCategory[] = [];
  const liveCategoryIds = new Set<string>();
  for (const row of categoryRows) {
    if (bool(row.tombstone)) continue;
    const id = str(row.id);
    if (!id) continue;
    liveCategoryIds.add(id);
    categories.push({
      id,
      groupId: text(row.cat_group),
      name: text(row.name),
      isIncome: bool(row.is_income),
      hidden: bool(row.hidden),
      sortOrder: numberOrNull(row.sort_order),
    });
  }
  categories.sort((a, b) => bySort(a.sortOrder, b.sortOrder) || byText(a.id, b.id));
  const categoryOrder = new Map(categories.map((category, i) => [category.id, i]));
  const resolveCategory = (id: string | null): string | null => {
    if (!id) return null;
    const mapped = categoryMapping.get(id) ?? id;
    return liveCategoryIds.has(mapped) ? mapped : null;
  };

  // Payees: keep the full table to recognise transfer payees, but expose only ordinary live payees.
  const payeeMapping = new Map<string, string>();
  for (const row of rows('payee_mapping')) {
    const id = str(row.id);
    const target = str(row.targetId);
    if (id && target) payeeMapping.set(id, target);
  }
  const allPayees = new Map<string, { id: string; name: string; transferAccountId: string | null; tombstone: boolean }>();
  const payees: ActualPayee[] = [];
  for (const row of payeeRows) {
    const id = str(row.id);
    if (!id) continue;
    const transferAccountId = str(row.transfer_acct);
    allPayees.set(id, { id, name: text(row.name), transferAccountId, tombstone: bool(row.tombstone) });
    if (bool(row.tombstone) || transferAccountId) continue;
    payees.push({ id, name: text(row.name) });
  }
  payees.sort((a, b) => byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.id, b.id));
  const resolvePayee = (description: string | null): { payeeId: string | null; transferAccountId: string | null } => {
    if (!description) return { payeeId: null, transferAccountId: null };
    const target = payeeMapping.get(description) ?? description;
    const payee = allPayees.get(target);
    if (!payee || payee.tombstone) return { payeeId: null, transferAccountId: null };
    if (payee.transferAccountId) return { payeeId: null, transferAccountId: payee.transferAccountId };
    return { payeeId: payee.id, transferAccountId: null };
  };

  // Transactions: live rows, with splits nested under their live parent and both sides of transfers kept.
  const rawTransactions = new Map<string, Record<string, SqliteValue>>();
  for (const row of transactionRows) {
    const id = str(row.id);
    if (id) rawTransactions.set(id, row);
  }
  const liveTransactions = transactionRows.filter((row) => {
    if (bool(row.tombstone)) return false;
    const account = str(row.acct);
    if (!account || !accountIds.has(account)) return false;
    return str(row.date) !== null;
  });
  const childrenByParent = new Map<string, Record<string, SqliteValue>[]>();
  const topRows: Record<string, SqliteValue>[] = [];
  for (const row of liveTransactions) {
    if (bool(row.isChild)) {
      const parentId = str(row.parent_id);
      if (!parentId) continue;
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) ?? []), row]);
    } else {
      topRows.push(row);
    }
  }
  const transferAccountOf = (row: Record<string, SqliteValue>): string | null => {
    const payee = resolvePayee(str(row.description));
    if (payee.transferAccountId) return payee.transferAccountId;
    const transferId = idOrNull(row.transferred_id);
    const other = transferId ? rawTransactions.get(transferId) : undefined;
    return other ? str(other.acct) : null;
  };
  const splitOf = (row: Record<string, SqliteValue>): ActualSplit => {
    const payee = resolvePayee(str(row.description));
    return {
      id: text(row.id),
      amount: int(row.amount),
      categoryId: resolveCategory(str(row.category)),
      payeeId: payee.payeeId,
      memo: text(row.notes),
      cleared: clearedOf(row),
      reconciled: bool(row.reconciled),
      transferId: idOrNull(row.transferred_id),
      transferAccountId: transferAccountOf(row),
    };
  };
  const transactions: ActualTransaction[] = [];
  for (const row of topRows) {
    const id = str(row.id);
    if (!id) continue;
    const accountId = str(row.acct);
    if (!accountId) continue;
    const splitRows = [...(childrenByParent.get(id) ?? [])].sort((a, b) => {
      const order = bySortDesc(numberOrNull(a.sort_order), numberOrNull(b.sort_order));
      return order || byText(text(a.id), text(b.id));
    });
    const isSplit = bool(row.isParent) || splitRows.length > 0;
    const payee = resolvePayee(str(row.description));
    transactions.push({
      id,
      accountId,
      date: dateOf(row.date),
      amount: int(row.amount),
      payeeId: payee.payeeId,
      categoryId: isSplit ? null : resolveCategory(str(row.category)),
      memo: text(row.notes),
      cleared: clearedOf(row),
      reconciled: bool(row.reconciled),
      startingBalance: bool(row.starting_balance_flag),
      transferId: idOrNull(row.transferred_id),
      transferAccountId: transferAccountOf(row),
      importedId: idOrNull(row.financial_id),
      importedPayee: idOrNull(row.imported_description),
      scheduleId: idOrNull(row.schedule),
      isSplit,
      splits: splitRows.map(splitOf),
    });
  }
  transactions.sort((a, b) => byText(a.date, b.date) || byText(a.id, b.id));

  // Monthly budgeted amounts from the table for this budget type (zero_budgets for envelope, reflect_budgets for
  // tracking). Actual's own budget queries only show rows whose category is live.
  const budgetTable = budgetType === 'tracking' ? 'reflect_budgets' : 'zero_budgets';
  const budgeted: ActualBudgetedAmount[] = [];
  for (const row of rows(budgetTable)) {
    const categoryId = str(row.category);
    if (!categoryId || !liveCategoryIds.has(categoryId)) continue;
    budgeted.push({
      month: monthOf(row.month, 'budget row'),
      categoryId,
      amount: int(row.amount),
      carryover: bool(row.carryover),
    });
  }
  budgeted.sort(
    (a, b) =>
      byText(a.month, b.month) ||
      (categoryOrder.get(a.categoryId) ?? 0) - (categoryOrder.get(b.categoryId) ?? 0) ||
      byText(a.categoryId, b.categoryId),
  );

  const buffered: ActualBufferedMonth[] = [];
  if (budgetType !== 'tracking') {
    for (const row of rows('zero_budget_months')) {
      const month = str(row.id);
      if (!month) continue;
      buffered.push({ month: monthOf(month, 'buffered month'), buffered: int(row.buffered) });
    }
    buffered.sort((a, b) => byText(a.month, b.month));
  }

  let firstMonth: string | null = null;
  for (const row of transactionRows) {
    if (bool(row.isChild) || str(row.date) === null) continue;
    const month = dateOf(row.date).slice(0, 7);
    if (!firstMonth || month < firstMonth) firstMonth = month;
  }

  const notes: Record<string, string> = {};
  for (const row of rows('notes')) {
    const id = str(row.id);
    if (id && text(row.note).trim()) notes[id] = text(row.note);
  }

  // Schedules: the next date from schedules_next_date (its local one while the two timestamps agree, as Actual's
  // v_schedules view picks it), and the rest from the conditions and actions of the rule behind each.
  const ruleRows = rows('rules').filter((row) => !bool(row.tombstone));
  const ruleById = new Map(ruleRows.map((row) => [text(row.id), row]));
  const nextDates = new Map<string, string>();
  for (const row of rows('schedules_next_date')) {
    if (bool(row.tombstone)) continue;
    const date = int(row.local_next_date_ts) === int(row.base_next_date_ts) ? row.local_next_date : row.base_next_date;
    if (str(date)) nextDates.set(text(row.schedule_id), dateOf(date));
  }
  const schedules: ActualSchedule[] = [];
  const scheduleRules = new Set<string>();
  for (const row of rows('schedules')) {
    const ruleId = text(row.rule);
    scheduleRules.add(ruleId);
    if (bool(row.tombstone) || bool(row.completed)) continue;
    const id = str(row.id);
    const rule = ruleById.get(ruleId);
    if (!id || !rule) continue;
    const conditions = listOf(rule.conditions);
    const actions = listOf(rule.actions);
    const is = (field: string, stored: string) => conditions.find((c) => c.op === 'is' && (c.field === field || c.field === stored))?.value;
    const setTo = (field: string) => actions.find((a) => a.op === 'set' && a.field === field && !splitIndexOf(a))?.value;
    const amount = conditions.find((c) => c.field === 'amount' && (c.op === 'is' || c.op === 'isapprox' || c.op === 'isbetween'));
    const accountId = asText(is('account', 'acct'));
    const payee = resolvePayee(asText(is('payee', 'description')));
    const memo = setTo('notes');
    const date = conditions.find((c) => c.field === 'date' && (c.op === 'is' || c.op === 'isapprox'));
    schedules.push({
      id,
      name: text(row.name),
      nextDate: nextDates.get(id) ?? null,
      accountId: accountId && accountIds.has(accountId) ? accountId : null,
      payeeId: payee.payeeId,
      transferAccountId: payee.transferAccountId,
      amount: scheduledAmount(amount?.value),
      amountKind: amount?.op === 'isapprox' || amount?.op === 'isbetween' ? amount.op : 'is',
      date: recurrenceOf(date?.value),
      dateExact: date?.op === 'is',
      posts: bool(row.posts_transaction),
      categoryId: resolveCategory(asText(setTo('category'))),
      memo: typeof memo === 'string' ? memo : '',
      hasSplits: actions.some((a) => splitIndexOf(a) > 0),
    });
  }
  schedules.sort((a, b) => byText(a.nextDate ?? '', b.nextDate ?? '') || byText(a.id, b.id));

  const templated = categoryRows.filter((row) => {
    const id = str(row.id);
    return id && liveCategoryIds.has(id) && ((text(row.goal_def).trim() || '[]') !== '[]' || /^\s*#(template|goal)\b/m.test(notes[id] ?? ''));
  });
  const unread = {
    rules: ruleRows.filter((row) => !scheduleRules.has(text(row.id))).length,
    templates: templated.length,
    payeeLocations: rows('payee_locations').filter((row) => !bool(row.tombstone)).length,
  };

  return { name, preferences, accounts, categoryGroups, categories, payees, transactions, budgeted, buffered, firstMonth, notes, schedules, unread };
}

type RulePart = { op?: unknown; field?: unknown; value?: unknown; options?: unknown };
/** A rule's conditions or actions, which Actual keeps as JSON; none when they can't be read. */
function listOf(value: SqliteValue | undefined): RulePart[] {
  try {
    const list: unknown = JSON.parse(text(value) || '[]');
    return Array.isArray(list) ? list.filter((x): x is RulePart => !!x && typeof x === 'object') : [];
  } catch {
    return [];
  }
}
/** Which line of a split an action is for; 0 for the transaction itself. */
const splitIndexOf = (a: RulePart): number => Number((a.options as { splitIndex?: unknown } | null | undefined)?.splitIndex ?? 0) || 0;
const asText = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
/** The amount a schedule's transactions get (github.com/actualbudget/actual/packages/loot-core/src/shared/schedules.ts, getScheduledAmount). */
function scheduledAmount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  const range = value as { num1?: unknown; num2?: unknown } | null | undefined;
  return range && typeof range === 'object' ? Math.round(((Number(range.num1) || 0) + (Number(range.num2) || 0)) / 2) : 0;
}
function recurrenceOf(value: unknown): string | ActualRecurrence | null {
  const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (isDay(value)) return value;
  const r = value as ActualRecurrence | null | undefined;
  return r && typeof r === 'object' && ['daily', 'weekly', 'monthly', 'yearly'].includes(r.frequency) && isDay(r.start) ? r : null;
}

/** The folder holding both db.sqlite and metadata.json ('' for the root, or one shared folder), or null. */
function actualDirOf(names: string[] | null): string | null {
  if (!names) return null;
  const dbDirs = names.filter((n) => n === 'db.sqlite' || n.endsWith('/db.sqlite')).map((n) => n.slice(0, -'db.sqlite'.length));
  const metaDirs = names.filter((n) => n === 'metadata.json' || n.endsWith('/metadata.json')).map((n) => n.slice(0, -'metadata.json'.length));
  const shared = dbDirs.filter((dir) => metaDirs.includes(dir));
  if (shared.includes('')) return '';
  return shared.length === 1 ? shared[0] : null;
}

/** Entry names from a zip's central directory, without decompressing any entry; null when it isn't a zip. */
function zipEntryNames(bytes: Uint8Array): string[] | null {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    if (at + 46 + nameLength > bytes.length) return null;
    names.push(decode.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}

const str = (value: SqliteValue | undefined): string | null => {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  return null;
};
const text = (value: SqliteValue | undefined): string => str(value) ?? '';
const idOrNull = (value: SqliteValue | undefined): string | null => {
  const s = str(value);
  return s ? s : null;
};
const int = (value: SqliteValue | undefined): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  return 0;
};
const numberOrNull = (value: SqliteValue | undefined): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const bool = (value: SqliteValue | undefined): boolean => value === 1 || value === '1' || value === 'true';
/** Cleared unless it says not: the column's own default, which SQLite leaves out of rows older than the column. */
const clearedOf = (row: Record<string, SqliteValue>): boolean => row.cleared == null || bool(row.cleared);
const dateOf = (value: SqliteValue | undefined): string => {
  const s = str(value);
  if (!s) throw new NotActualError('An Actual transaction has no date.');
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  throw new NotActualError(`An Actual transaction has an unreadable date: ${s}.`);
};
const monthOf = (value: SqliteValue | undefined, what: string): string => {
  const s = str(value);
  if (!s) throw new NotActualError(`An Actual ${what} has no month.`);
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  throw new NotActualError(`An Actual ${what} has an unreadable month: ${s}.`);
};
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const bySort = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};
const bySortDesc = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
};
