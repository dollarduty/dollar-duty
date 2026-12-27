// Plain, read-only data read from an Actual Budget export (the zip Actual makes when exporting a budget: db.sqlite and
// metadata.json, at the zip root or together in one folder; see github.com/actualbudget/actual/packages/loot-core/src/server/cloud-storage.ts
// exportBuffer and importBuffer, and github.com/actualbudget/actual/packages/desktop-client/src/components/modals/manager/ImportActualModal.tsx).
//
// Nothing here converts a budget or writes a YNAB 4 entity. The conversion from these types into a YNAB 4 budget is
// actual-convert.ts's step. To make that straightforward:
// - Ids are Actual's own ids, unchanged, so rows can be joined: transactions to accounts/categories/payees, a transfer
//   side to its other side, budgeted amounts to categories.
// - Money is kept exact and signed as Actual stores it: an integer in hundredths of the budget currency's unit (12.34 is
//   1234), never a rounded or floating currency amount. The converter can divide by 100 once, or scale to the budget's
//   decimal places.
// - Dates are `yyyy-mm-dd` strings and months are `yyyy-mm` strings, as YNAB 4 writes them.
// - Tombstoned (deleted) rows and split children without a live parent are left out, as Actual's own views leave them out
//   (github.com/actualbudget/actual/packages/loot-core/src/server/aql/schema/index.ts, views.transactions/payees/categories).

/** An Actual Budget export, read without changing it. */
export interface ActualBudget {
  /** metadata.json's budgetName (trimmed), or `Imported budget` when it has none. */
  name: string;
  preferences: ActualPreferences;
  /** Live accounts, sorted by sortOrder (nulls last), then name, then id. */
  accounts: ActualAccount[];
  /** Live category groups, sorted by expense/income, sortOrder, then id (Actual's own order). */
  categoryGroups: ActualCategoryGroup[];
  /** Live categories, sorted by sortOrder then id. A category's group is in `categoryGroups`. */
  categories: ActualCategory[];
  /** Live ordinary payees (not transfer payees), sorted by name ignoring case, then id. Transfer payees are represented
   * by a transaction's or split's `transferAccountId`, so a converter doesn't need to make them separately. */
  payees: ActualPayee[];
  /** Live top-level transactions, oldest first (date, then id), with their split lines nested under `splits`. Both
   * sides of a transfer are present as their own transactions; `transferId` names the other side. Transactions in
   * tombstoned accounts are left out, and a split line whose parent is gone is not included. */
  transactions: ActualTransaction[];
  /** Budgeted amounts from the budget's own table: `zero_budgets` (envelope) or `reflect_budgets` (tracking), sorted
   * by month then category order. Rows for categories that no longer exist are left out. */
  budgeted: ActualBudgetedAmount[];
  /** Money held for a later month from `zero_budget_months.buffered`, sorted by month; empty for tracking budgets. */
  buffered: ActualBufferedMonth[];
  /** The month (yyyy-mm) of the earliest transaction row, a deleted one included, or null with none: Actual's budget starts
   * three months before it (github.com/actualbudget/actual/packages/loot-core/src/server/budget/base.ts, createAllBudgets), and it doesn't
   * count what was budgeted earlier. */
  firstMonth: string | null;
  /** Notes by what they are on: a category's or group's id, `account-<id>`, or `budget-<yyyy-mm>` for a month. */
  notes: Record<string, string>;
  /** Live schedules, completed ones left out, by next date, then id. */
  schedules: ActualSchedule[];
  /** How many of what isn't read here the export has, to say what is left out. */
  unread: { rules: number; templates: number; payeeLocations: number };
}

/** How a schedule repeats, as Actual keeps it (github.com/actualbudget/actual/packages/loot-core/src/types/models/schedule.ts, RecurConfig). */
export interface ActualRecurrence {
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  /** For monthly: days of the month (`day`, -1 the last), or the nth of a weekday. */
  patterns?: { value: number; type: string }[];
  skipWeekend?: boolean;
  /** yyyy-mm-dd */
  start: string;
  endMode?: 'never' | 'after_n_occurrences' | 'on_date';
  weekendSolveMode?: 'before' | 'after';
}

/** A schedule, read from the rule behind it: Actual keeps its account, payee, amount and date as that rule's conditions. */
export interface ActualSchedule {
  id: string;
  /** '' when it has none. */
  name: string;
  /** yyyy-mm-dd, or null when Actual has worked none out. */
  nextDate: string | null;
  /** Null when the schedule names no account, or a deleted one. */
  accountId: string | null;
  payeeId: string | null;
  transferAccountId: string | null;
  /** Hundredths of a currency unit; the middle of the two for a range, as Actual enters one. */
  amount: number;
  /** `is`: exact; `isapprox`: about; `isbetween`: a range. */
  amountKind: 'is' | 'isapprox' | 'isbetween';
  /** One day (yyyy-mm-dd), how it repeats, or null when unreadable. */
  date: string | ActualRecurrence | null;
  /** The date is exact (`is`), so a payment on another day isn't this one's: else Actual takes one up to 2 days early. */
  dateExact: boolean;
  /** Actual enters its transactions by itself. */
  posts: boolean;
  /** What the schedule's rule sets on each transaction it makes. */
  categoryId: string | null;
  memo: string;
  /** Whether the rule splits the transaction. */
  hasSplits: boolean;
}

export interface ActualPreferences {
  /** `envelope` (Actual's zero-based budget, table zero_budgets) or `tracking` (reflect_budgets). */
  budgetType: 'envelope' | 'tracking';
  /** ISO code from Actual's `defaultCurrencyCode` preference (e.g. `USD`), or null when unset. */
  currencyCode: string | null;
  /** Actual's `numberFormat` preference (`comma-dot`, `dot-comma`, `space-comma`, `apostrophe-dot`, `comma-dot-in`), or null. */
  numberFormat: string | null;
  /** Actual's `dateFormat` preference (`MM/dd/yyyy`, `dd/MM/yyyy`, `yyyy-MM-dd`, ...), or null. */
  dateFormat: string | null;
  /** Actual's `hideFraction` preference. */
  hideFraction: boolean;
}

export interface ActualAccount {
  id: string;
  name: string;
  /** Actual's offbudget flag: true for tracking (off-budget) accounts. */
  offBudget: boolean;
  closed: boolean;
  sortOrder: number | null;
  /** Actual's `last_reconciled` value (normally milliseconds since the epoch as a string), or null. */
  lastReconciled: string | null;
}

export interface ActualCategoryGroup {
  id: string;
  name: string;
  /** True for Actual's income group(s). */
  isIncome: boolean;
  hidden: boolean;
  sortOrder: number | null;
}

export interface ActualCategory {
  id: string;
  /** The `ActualCategoryGroup.id` this category sits in. */
  groupId: string;
  name: string;
  /** True for an income category. */
  isIncome: boolean;
  hidden: boolean;
  sortOrder: number | null;
}

export interface ActualPayee {
  id: string;
  name: string;
}

/** A split line of a split transaction. It shares its parent's account and date. */
export interface ActualSplit {
  id: string;
  /** Hundredths of a currency unit; negative is money out. */
  amount: number;
  /** Resolved through Actual's category mapping if the category was merged; null when uncategorized. */
  categoryId: string | null;
  /** Ordinary payee id (usually the parent's payee), or null for no payee or a transfer line. */
  payeeId: string | null;
  memo: string;
  cleared: boolean;
  reconciled: boolean;
  /** Other side's transaction id if this split line is a transfer, or null. */
  transferId: string | null;
  /** Account the other side of a transfer line is in, or null. */
  transferAccountId: string | null;
}

export interface ActualTransaction {
  id: string;
  /** The `ActualAccount.id` this transaction belongs to. */
  accountId: string;
  /** yyyy-mm-dd */
  date: string;
  /** Hundredths of a currency unit; negative is money out. For a split parent this is Actual's total (the sum of its
   * splits), while the lines' amounts are in `splits`. */
  amount: number;
  /** Ordinary payee id, or null for no payee or a transfer (see `transferAccountId`). */
  payeeId: string | null;
  /** Resolved through Actual's category mapping if the category was merged; null when uncategorized or a split parent
   * (a split's categories are on its lines). */
  categoryId: string | null;
  memo: string;
  cleared: boolean;
  reconciled: boolean;
  /** Actual's starting_balance_flag: the opening-balance transaction Actual adds to an account. */
  startingBalance: boolean;
  /** The other side's transaction id for a transfer, or null. Both sides appear in `transactions`. */
  transferId: string | null;
  /** The account the other side of a transfer is in, or null. YNAB 4 makes its transfer payee from this. */
  transferAccountId: string | null;
  /** Actual's imported_id (a bank's transaction id), or null. */
  importedId: string | null;
  /** Actual's imported_payee (the bank's payee text), or null. */
  importedPayee: string | null;
  /** Actual's schedule id if the transaction came from a schedule, or null. */
  scheduleId: string | null;
  /** True for a split's parent, whose own amount Actual leaves out of the account's balance: its lines count instead. */
  isSplit: boolean;
  /** Split lines in Actual's display order; empty when the transaction isn't split. */
  splits: ActualSplit[];
}

export interface ActualBudgetedAmount {
  /** yyyy-mm */
  month: string;
  /** The live `ActualCategory.id` the amount is budgeted to. */
  categoryId: string;
  /** Hundredths of a currency unit budgeted that month. */
  amount: number;
  /** Actual's carryover flag for this category/month (Actual's negative-balance carryover setting). */
  carryover: boolean;
}

export interface ActualBufferedMonth {
  /** yyyy-mm */
  month: string;
  /** Hundredths of a currency unit held for a later month. */
  buffered: number;
}
