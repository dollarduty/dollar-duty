// A new-YNAB (nYNAB) budget as its API gives it (GET /v1/plans/{plan_id}, formerly /budgets/{budget_id}): YNAB's
// OpenAPI spec (https://api.ynab.com/papi/open_api_spec.yaml, PlanDetail), as Actual Budget's importer types it
// (github.com/actualbudget/actual/packages/loot-core/src/server/importers/ynab5-types.ts), cut to the fields the import reads.
// Amounts are milliunits: 1000 to the currency's whole unit, whatever its decimal places.

import type { AccountType } from './schema';

/** The budget's formats, as Create New Budget chooses them: both must be cultures desktop has. */
export interface ImportFormats {
  currencyLocale: string;
  dateLocale: string;
}

export interface NynabBudget {
  id: string;
  name: string;
  /** Some third-party exporters name it so. */
  budget_name?: string;
  first_month?: string;
  last_month?: string;
  date_format?: { format: string } | null;
  currency_format?: NynabCurrencyFormat | null;
  accounts: NynabAccount[];
  payees: NynabPayee[];
  payee_locations?: { id: string; deleted: boolean }[];
  category_groups: NynabCategoryGroup[];
  categories: NynabCategory[];
  months: NynabMonth[];
  transactions: NynabTransaction[];
  subtransactions: NynabSubtransaction[];
  scheduled_transactions: NynabScheduled[];
  scheduled_subtransactions: NynabScheduledSub[];
  /** Never in YNAB's API, which gives a flag's name on each transaction: a fresh start's (budget/session/fresh-start.ts), by the colour here. */
  flag_names?: Record<string, string>;
  /** Never in YNAB's API: set on a budget read from another app (actual-convert.ts), with what this shape can't say of it. */
  from?: ConvertedFrom;
}

/** Another app's budget put in this shape: what its import needs besides. Amounts are milliunits, months yyyy-mm. */
export interface ConvertedFrom {
  /** The app's name, for the words. */
  app: 'Actual';
  /** It budgets nothing ahead (Actual's tracking budgets), so it has no figures to set beside this budget's. */
  tracking: boolean;
  /** The category standing for income kept for next month: YNAB 4's own Income: Available next month. */
  nextMonthIncome: string;
  /** Money the app held back from each month's To Budget by hand. YNAB 4 can't hold any. */
  held: Record<string, number>;
  /** Money with no category up to and including each month, which the app counts nowhere in the budget and YNAB 4 does. */
  uncategorized: Record<string, number>;
  /** For the report, as ImportReport.dropped and .changed. */
  dropped: string[];
  changed: string[];
  /** Why it can't be imported at all: the rest of the budget is then empty. */
  refused?: string;
}

export interface NynabCurrencyFormat {
  iso_code: string;
  decimal_digits: number;
  /** 123456.78 as the plan writes it ("123.456,78"). */
  example_format?: string;
  decimal_separator?: string;
  group_separator?: string;
  symbol_first?: boolean;
  display_symbol?: boolean;
}

export type NynabAccountType =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'creditCard'
  | 'lineOfCredit'
  | 'otherAsset'
  | 'otherLiability'
  | 'mortgage'
  | 'autoLoan'
  | 'studentLoan'
  | 'personalLoan'
  | 'medicalDebt'
  | 'otherDebt';

export interface NynabAccount {
  id: string;
  name: string;
  type: NynabAccountType;
  /** Never in YNAB's API: the YNAB 4 type chosen for an account of another app's budget, which wins over `type`. */
  ynab4Type?: AccountType;
  on_budget: boolean;
  closed: boolean;
  note?: string | null;
  balance: number;
  cleared_balance: number;
  /** When the account was last reconciled (an ISO time), or null. */
  last_reconciled_at?: string | null;
  uncleared_balance: number;
  transfer_payee_id?: string | null;
  /** Loan details by the day each took effect (yyyy-mm-dd): the yearly rate in thousandths of a percent (6500 is 6.5%),
   * the minimum payment and the escrow in milliunits. */
  debt_interest_rates?: Record<string, number> | null;
  debt_minimum_payments?: Record<string, number> | null;
  debt_escrow_amounts?: Record<string, number> | null;
  deleted: boolean;
}

export interface NynabPayee {
  id: string;
  name: string;
  transfer_account_id?: string | null;
  /** How the payee's category is filled in, and the category: absent from exports made before the API gave them. */
  categorization?: 'history' | 'fixed' | 'none' | (string & {}) | null;
  default_category_id?: string | null;
  /** Not suggested when entering a transaction: absent from exports made before the API gave it. */
  hidden?: boolean;
  deleted: boolean;
}

export interface NynabCategoryGroup {
  id: string;
  name: string;
  hidden: boolean;
  /** Never in YNAB's API, whose groups have no note: a fresh start's (budget/session/fresh-start.ts), whose groups may have one. */
  note?: string | null;
  /** YNAB's own groups (Internal Master Category, Credit Card Payments, Hidden Categories). */
  internal?: boolean;
  deleted: boolean;
}

export interface NynabCategory {
  id: string;
  category_group_id: string;
  name: string;
  hidden: boolean;
  deleted: boolean;
  note?: string | null;
  budgeted: number;
  balance: number;
  /** Never in YNAB's API: on a month's category, what YNAB 4 does with a balance below zero from this month on (null or absent: as the month before). */
  overspending?: 'AffectsBuffer' | 'Confined' | null;
  goal_type?: string | null;
  /** "Set aside another" (true) or "Refill up to" (false), for a NEED target. */
  goal_needs_whole_amount?: boolean | null;
  /** The day a target is due: a weekday 0–6 (Sunday first) for a weekly one, else the day of the month. */
  goal_day?: number | null;
  /** 0 none, 1 monthly, 2 weekly, 13 yearly (each times goal_cadence_frequency); 3–12 every 2–11 months, 14 every 2 years. */
  goal_cadence?: number | null;
  goal_cadence_frequency?: number | null;
  /** yyyy-mm-dd: when the target was made. */
  goal_creation_month?: string | null;
  /** Milliunits. */
  goal_target?: number | null;
  /** yyyy-mm-dd: the month the target is due. */
  goal_target_month?: string | null;
  /** ISO time the target was snoozed, for that month. */
  goal_snoozed_at?: string | null;
}

export interface NynabMonth {
  age_of_money?: number | null;
  /** yyyy-mm-01 */
  month: string;
  note?: string | null;
  to_be_budgeted: number;
  deleted?: boolean;
  categories: NynabCategory[];
}

export type NynabFlag = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | '' | null;

export interface NynabTransaction {
  id: string;
  /** yyyy-mm-dd */
  date: string;
  amount: number;
  memo?: string | null;
  cleared: 'cleared' | 'uncleared' | 'reconciled';
  approved: boolean;
  flag_color?: NynabFlag;
  flag_name?: string | null;
  account_id: string;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  transfer_transaction_id?: string | null;
  import_id?: string | null;
  import_payee_name_original?: string | null;
  deleted: boolean;
}

export interface NynabSubtransaction {
  id: string;
  transaction_id: string;
  amount: number;
  memo?: string | null;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  transfer_transaction_id?: string | null;
  deleted: boolean;
}

export type NynabFrequency =
  | 'never'
  | 'daily'
  | 'weekly'
  | 'everyOtherWeek'
  | 'twiceAMonth'
  | 'every4Weeks'
  | 'monthly'
  | 'everyOtherMonth'
  | 'every3Months'
  | 'every4Months'
  | 'twiceAYear'
  | 'yearly'
  | 'everyOtherYear';

export interface NynabScheduled {
  id: string;
  date_first: string;
  date_next: string;
  frequency: NynabFrequency;
  amount: number;
  memo?: string | null;
  flag_color?: NynabFlag;
  flag_name?: string | null;
  account_id: string;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  deleted: boolean;
  /** Never in YNAB's API: another app's schedule that only reminds, and enters nothing by itself. */
  remind?: boolean;
}

export interface NynabScheduledSub {
  id: string;
  scheduled_transaction_id: string;
  amount: number;
  memo?: string | null;
  payee_id?: string | null;
  category_id?: string | null;
  transfer_account_id?: string | null;
  deleted: boolean;
}
