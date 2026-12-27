// The tables of an Actual Budget export, each read into the plain data of actual-types.ts. Rows Actual keeps as deleted
// are left out, and merged payees and categories are followed to the one they became.
import type {
  ActualAccount,
  ActualBudget,
  ActualBudgetedAmount,
  ActualBufferedMonth,
  ActualCategory,
  ActualCategoryGroup,
  ActualPayee,
  ActualPreferences,
  ActualSplit,
  ActualTransaction,
} from './actual-types';
import {
  bool,
  byText,
  bySort,
  bySortDesc,
  clearedOf,
  dateOf,
  idOrNull,
  int,
  monthOf,
  NotActualError,
  numberOrNull,
  type Row,
  str,
  text,
} from './actual-values';
import type { SqliteValue } from './sqlite';

/** The export's tables: `rows` of one it may lack, and `need` for one every Actual database has. */
export interface Tables {
  rows(table: string): Row[];
  need(table: string): Row[];
}

export function tablesOf(tables: ReadonlyMap<string, { rows: Record<string, SqliteValue>[] }>): Tables {
  return {
    rows: (table) => tables.get(table)?.rows ?? [],
    need(table) {
      const found = tables.get(table);
      if (!found) throw new NotActualError(`This isn’t an Actual Budget database: it has no ${table} table.`);
      return found.rows;
    },
  };
}

export function readPreferences({ rows }: Tables): ActualPreferences {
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
  return {
    budgetType,
    currencyCode: currencyValue ? currencyValue : null,
    numberFormat: numberFormat ? numberFormat : null,
    dateFormat: dateFormat ? dateFormat : null,
    hideFraction: prefs.get('hideFraction') === 'true',
  };
}

export function readAccounts({ need }: Tables): ActualAccount[] {
  const accounts: ActualAccount[] = [];
  for (const row of need('accounts')) {
    if (bool(row.tombstone)) continue;
    const id = str(row.id);
    if (!id) continue;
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
  return accounts;
}

export function readCategoryGroups({ need }: Tables): ActualCategoryGroup[] {
  const categoryGroups: ActualCategoryGroup[] = [];
  for (const row of need('category_groups')) {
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
  return categoryGroups;
}

export function readCategories({ need }: Tables): ActualCategory[] {
  const categories: ActualCategory[] = [];
  for (const row of need('categories')) {
    if (bool(row.tombstone)) continue;
    const id = str(row.id);
    if (!id) continue;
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
  return categories;
}

/** The live category an id stands for, its own or the one it was merged into; null when that is deleted. */
export type ResolveCategory = (id: string | null) => string | null;

export function categoryResolver({ rows }: Tables, live: ReadonlySet<string>): ResolveCategory {
  const categoryMapping = new Map<string, string>();
  for (const row of rows('category_mapping')) {
    const id = str(row.id);
    const target = str(row.transferId);
    if (id && target) categoryMapping.set(id, target);
  }
  return (id) => {
    if (!id) return null;
    const mapped = categoryMapping.get(id) ?? id;
    return live.has(mapped) ? mapped : null;
  };
}

/** The payee an id stands for, or the account it transfers to. */
export type ResolvePayee = (description: string | null) => { payeeId: string | null; transferAccountId: string | null };

/** The ordinary payees, and how to find any: Actual keeps a transfer as a payee too. */
export function readPayees({ rows, need }: Tables): { payees: ActualPayee[]; resolvePayee: ResolvePayee } {
  // Payees: keep the full table to recognise transfer payees, but expose only ordinary live payees.
  const payeeMapping = new Map<string, string>();
  for (const row of rows('payee_mapping')) {
    const id = str(row.id);
    const target = str(row.targetId);
    if (id && target) payeeMapping.set(id, target);
  }
  const allPayees = new Map<
    string,
    { id: string; name: string; transferAccountId: string | null; tombstone: boolean }
  >();
  const payees: ActualPayee[] = [];
  for (const row of need('payees')) {
    const id = str(row.id);
    if (!id) continue;
    const transferAccountId = str(row.transfer_acct);
    allPayees.set(id, { id, name: text(row.name), transferAccountId, tombstone: bool(row.tombstone) });
    if (bool(row.tombstone) || transferAccountId) continue;
    payees.push({ id, name: text(row.name) });
  }
  payees.sort((a, b) => byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.id, b.id));
  const resolvePayee: ResolvePayee = (description) => {
    if (!description) return { payeeId: null, transferAccountId: null };
    const target = payeeMapping.get(description) ?? description;
    const payee = allPayees.get(target);
    if (!payee || payee.tombstone) return { payeeId: null, transferAccountId: null };
    if (payee.transferAccountId) return { payeeId: null, transferAccountId: payee.transferAccountId };
    return { payeeId: payee.id, transferAccountId: null };
  };
  return { payees, resolvePayee };
}

/** What a transaction's ids are looked up in. */
export interface Lookups {
  accountIds: ReadonlySet<string>;
  resolveCategory: ResolveCategory;
  resolvePayee: ResolvePayee;
}

const REPEATED_ID =
  'The Actual Budget export is damaged: two of its transactions or split lines have the same id, so they can’t be told apart. Export it from Actual again and choose the new file.';

/** Actual counts one in its account and its budget all the same, so leaving it out would lose its money unseen. */
const noId = (date: string) =>
  `The Actual Budget export is damaged: a transaction on ${date} has no id, so it can’t be brought in. Export it from Actual again and choose the new file.`;

export function readTransactions(
  { need }: Tables,
  { accountIds, resolveCategory, resolvePayee }: Lookups,
): ActualTransaction[] {
  const transactionRows = need('transactions');
  // Transactions: live rows, with splits nested under their live parent and both sides of transfers kept.
  const rawTransactions = new Map<string, Row>();
  const repeated = new Set<string>();
  for (const row of transactionRows) {
    const id = str(row.id);
    if (!id) continue;
    if (rawTransactions.has(id)) repeated.add(id);
    rawTransactions.set(id, row);
  }
  // Only a damaged file repeats an id, and which row is the true one can't be told, even when one is deleted. Checked
  // where an id is used, so rows left out may repeat; so may rows with no id, which SQLite allows and nothing links to.
  const checkOnce = (id: string | null) => {
    if (id && repeated.has(id)) throw new NotActualError(REPEATED_ID);
  };
  const liveTransactions = transactionRows.filter((row) => {
    if (bool(row.tombstone)) return false;
    const account = str(row.acct);
    if (!account || !accountIds.has(account)) return false;
    return str(row.date) !== null;
  });
  const childrenByParent = new Map<string, Row[]>();
  const topRows: Row[] = [];
  for (const row of liveTransactions) {
    if (bool(row.isChild)) {
      const parentId = str(row.parent_id);
      if (!parentId) continue;
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) ?? []), row]);
    } else {
      topRows.push(row);
    }
  }
  const transferAccountOf = (row: Row): string | null => {
    const payee = resolvePayee(str(row.description));
    if (payee.transferAccountId) return payee.transferAccountId;
    const transferId = idOrNull(row.transferred_id);
    checkOnce(transferId);
    const other = transferId ? rawTransactions.get(transferId) : undefined;
    return other ? str(other.acct) : null;
  };
  const splitOf = (row: Row): ActualSplit => {
    checkOnce(str(row.id));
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
    if (!id) throw new NotActualError(noId(dateOf(row.date)));
    checkOnce(id);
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
  return transactions;
}

/** The month of the first transaction, deleted ones too: where Actual's budget starts. */
export function firstMonthOf({ need }: Tables): string | null {
  let firstMonth: string | null = null;
  for (const row of need('transactions')) {
    if (bool(row.isChild) || str(row.date) === null) continue;
    const month = dateOf(row.date).slice(0, 7);
    if (!firstMonth || month < firstMonth) firstMonth = month;
  }
  return firstMonth;
}

export function readBudgeted(
  { rows }: Tables,
  budgetType: ActualPreferences['budgetType'],
  categories: ActualCategory[],
): ActualBudgetedAmount[] {
  const categoryOrder = new Map(categories.map((category, i) => [category.id, i]));
  // Monthly budgeted amounts from the table for this budget type (zero_budgets for envelope, reflect_budgets for
  // tracking). Actual's own budget queries only show rows whose category is live.
  const budgetTable = budgetType === 'tracking' ? 'reflect_budgets' : 'zero_budgets';
  const budgeted: ActualBudgetedAmount[] = [];
  for (const row of rows(budgetTable)) {
    const categoryId = str(row.category);
    if (!categoryId || !categoryOrder.has(categoryId)) continue;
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
  return budgeted;
}

/** What was held back for the next month; a tracking budget holds nothing. */
export function readBuffered({ rows }: Tables, budgetType: ActualPreferences['budgetType']): ActualBufferedMonth[] {
  const buffered: ActualBufferedMonth[] = [];
  if (budgetType !== 'tracking') {
    for (const row of rows('zero_budget_months')) {
      const month = str(row.id);
      if (!month) continue;
      buffered.push({ month: monthOf(month, 'buffered month'), buffered: int(row.buffered) });
    }
    buffered.sort((a, b) => byText(a.month, b.month));
  }
  return buffered;
}

export function readNotes({ rows }: Tables): ActualBudget['notes'] {
  const notes: Record<string, string> = {};
  for (const row of rows('notes')) {
    const id = str(row.id);
    if (id && text(row.note).trim()) notes[id] = text(row.note);
  }
  return notes;
}

/** How much of the export this app has no place for. */
export function countUnread(
  { rows, need }: Tables,
  categories: ActualCategory[],
  notes: ActualBudget['notes'],
): ActualBudget['unread'] {
  const live = new Set(categories.map((category) => category.id));
  const templated = need('categories').filter((row) => {
    const id = str(row.id);
    return (
      id &&
      live.has(id) &&
      ((text(row.goal_def).trim() || '[]') !== '[]' || /^\s*#(template|goal)\b/m.test(notes[id] ?? ''))
    );
  });
  const schedules = new Set(rows('schedules').map((row) => text(row.rule)));
  return {
    rules: rows('rules').filter((row) => !bool(row.tombstone) && !schedules.has(text(row.id))).length,
    templates: templated.length,
    payeeLocations: rows('payee_locations').filter((row) => !bool(row.tombstone)).length,
  };
}
