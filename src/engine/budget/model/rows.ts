// The rows and figures the screens show, as view.ts works them out from the budget.
import type { Currency } from '../../core/currency';
import type { Rules } from '../../core/math';
import type { Frequency } from '../../core/schedule';
import type { Target, TargetProgress } from '../../core/targets';
import type { Categorization } from './payee-modes';
import type { Act, RuleOperator } from './values';

/**
 * [budgeted, activity, available, overspending]; activity is negative for money spent. The fourth is 'carry' when
 * desktop carries this category's overspending into next month inside the category (OverspendingHandling.Confined,
 * shown on desktop as an arrow in the pill), else 'cash' when it is overspent, else absent. On new YNAB's rules it is
 * 'credit' when all of the overspending is card spending nothing funded (it stays card debt, not out of next month).
 */
export type CategoryMonth = [
  budgeted: number,
  activity: number,
  available: number,
  overspending?: 'cash' | 'carry' | 'credit',
];

export interface Month {
  /** yyyy-mm */
  month: string;
  /** New YNAB's Age of Money at the month's end, in days (age-of-money.ts); null before anything was spent. */
  ageOfMoney?: number | null;
  notBudgetedLastMonth: number;
  overspentLastMonth: number;
  income: number;
  budgeted: number;
  /** The month's total outflows, negative when money went out, as desktop shows it (`-totalSpent`). */
  outflows: number;
  /** Desktop's "Remaining": the sum of every category's balance for the month (`totalCategoryBalance`). */
  remaining: number;
  availableToBudget: number;
  /** New YNAB's rules only: what later months have assigned, up to what this month has, taken from its Available to Budget as YNAB's screen takes it. */
  assignedLater?: number;
  /**
   * New YNAB's rules only: its breakdown's "Inflow from Debt Account", what the cards change: card income taken back out
   * (cards change no Ready to Assign) and last month's credit overspending, which stays card debt.
   */
  fromDebt?: number;
  /** By category id: every category of the budget, Income aside. */
  categories: Record<string, CategoryMonth>;
  /** The month's note; '' when it has none. */
  note: string;
  /** Notes on categories this month, by category id. */
  notes: Record<string, string>;
  /** Categories whose budgeted amount was changed on this phone and waits to sync. */
  waiting: string[];
  /** Any income, budgeted amount or outflow, which Quick Budget's averages count. */
  hasData: boolean;
  /** What the schedules will spend in the month, by category id; categories with none are left out. */
  scheduled: Record<string, number>;
  /** What the schedules will do to each category in the month, signed as Activity (inflows too); categories with none are left out. */
  upcoming: Record<string, number>;
  /** How each category's target stands this month, in currency units, by category id; categories without one are left out. */
  targets?: Record<string, TargetProgress>;
  /**
   * New YNAB's rules only, from the current month on: by card payment category id, what a card with no target owes beyond
   * what its category holds, which marks its pill yellow as YNAB does.
   */
  cardShort?: Record<string, number>;
  /**
   * New YNAB's rules only, from the current month on: by category id, what the month's schedules will take (`due`) where
   * Available can't cover it, and by how much it falls short (`short`). It marks the pill yellow and counts as Underfunded.
   */
  bills?: Record<string, Bills>;
  /**
   * New YNAB's rules only: by card payment category id, what covering the month's card overspending (Uncategorized's
   * aside) would bring it, as covering an overspent category moves that money to the card's payment.
   */
  covering?: Record<string, number>;
  /** New YNAB's rules only: by card payment category id, what the month's payments to the card came to. */
  paid?: Record<string, number>;
}

/** Scheduled money a category can't cover yet (Month.bills). */
export interface Bills {
  due: number;
  short: number;
}

/** One transaction as a register shows it. */
export interface Transaction {
  id: string;
  accountId: string;
  accountName: string;
  /** yyyy-mm-dd */
  date: string;
  /** Negative for money out. */
  amount: number;
  payee: string;
  payeeId: string | null;
  /** The category as desktop labels it: its name, "Income for October", "Split (2)" or "Transfer". */
  category: string;
  categoryId: string | null;
  /** The other account, for a transfer. */
  transferAccountId: string | null;
  memo: string | null;
  /** Its check number, free text as desktop keeps it; absent when it has none. */
  checkNumber?: string;
  cleared: boolean;
  /** Reconciled, not merely cleared: desktop warns before changing its amount or date. */
  reconciled: boolean;
  flag: string | null;
  /**
   * For review: the scheduler or an import entered it and nobody has approved it yet, or
   * an import was matched to it. Desktop marks it until it is approved (kept) or rejected
   * (deleted).
   */
  review?: 'scheduled' | 'imported' | 'matched';
  /** A split: its lines carry its categories, and a line can move money to another account. */
  split: boolean;
  /**
   * A split's lines, in its order: each one's id, category (null when it has none, as a transfer line between budget
   * accounts), amount, memo, whether it is a transfer and to which account. Absent when not a split.
   */
  lines?: {
    id: string;
    categoryId: string | null;
    amount: number;
    memo: string;
    transfer: boolean;
    transferAccountId?: string | null;
  }[];
  /** The other side of a split's transfer line: its amount is changed in the split, which it belongs to. */
  splitLine?: true;
  /** 'edited': changed on this phone, waiting to sync. 'waiting': added on this phone, not uploaded yet. */
  state: 'synced' | 'edited' | 'waiting';
  /**
   * Entered from a schedule for a date it was already entered for: two devices entered it while a conflict carried the
   * schedule's old date back, so desktop entered it again as `<schedule>_<date>_1`. Likely one too many.
   */
  twice?: true;
}

/** A scheduled transaction as desktop's register lists it: its next occurrence, and how often it comes. */
export interface Scheduled extends Transaction {
  frequency: Frequency;
  /** Its next dates, from `date` on (one for a schedule that happens once). Desktop enters each on the first open on or after it. */
  next: string[];
  /** It only reminds (reminders.ts): from its date on it is due, until it is entered or skipped. */
  remind?: true;
}

/**
 * A schedule as one account's register shows it. A schedule is one entity, kept on the account it comes from; a transfer
 * also shows in the account it goes to, and there it names the account it comes from ("Transfer : Savings" in
 * Checking, as YNAB's register does), its amount turned to that side.
 */
export function scheduledSide(
  s: Pick<Scheduled, 'accountId' | 'accountName' | 'transferAccountId' | 'payee' | 'amount'>,
  accountId: string,
): { payee: string; amount: number } {
  if (s.transferAccountId === accountId && s.accountId !== accountId)
    return { payee: `Transfer : ${s.accountName}`, amount: -s.amount };
  return { payee: s.payee, amount: s.amount };
}

export interface Account {
  id: string;
  name: string;
  onBudget: boolean;
  /** YNAB 4's account type, e.g. "Checking", "CreditCard", "OtherAsset". */
  type: string;
  /** '' when it has none. */
  note: string;
  hidden: boolean;
  /** Desktop would delete it: it has no transactions, scheduled or entered. */
  deletable: boolean;
  cleared: number;
  uncleared: number;
  /** Cleared plus uncleared, desktop's working balance. */
  balance: number;
  /** The part of `cleared` already reconciled. */
  reconciled: number;
  /** When it was last reconciled (yyyy-mm-dd), or null. */
  lastReconciled: string | null;
  /** The check number desktop would fill in next. */
  nextCheckNumber: number;
  /** Its cleared transactions not yet reconciled, as [date, amount]: what reconciling to a statement date takes in. */
  toReconcile: [string, number][];
  /** A card's: the open account its last payment came from, however long ago; absent when it has had none. */
  paidFrom?: string;
  /** Newest first, as many as the register shows. */
  transactions: Transaction[];
  /** The account has more transactions than `transactions` shows. */
  more: boolean;
}

export interface Category {
  id: string;
  name: string;
  group: string;
  /** Income for this month or for next month. */
  income: boolean;
  /** The category's own note, apart from each month's; absent when it has none. */
  note?: string;
}

export interface CategoryGroup {
  id: string;
  name: string;
  /** The master category's own note; absent when it has none. */
  note?: string;
  /** Pre-YNAB Debt: its categories are named for their accounts, so only their order and hiding change here. */
  debt: boolean;
  categories: Category[];
}

export interface Payee {
  id: string;
  name: string;
  /** What desktop's autofill fills in for the payee: its category, memo and amount (negative for money out). */
  autoFillCategoryId: string | null;
  autoFillMemo: string;
  autoFillAmount: number;
  /** How `autoFillCategoryId` was chosen (payee-modes.ts); absent is the category last used. */
  categorization?: Categorization;
  /** The rules renaming imported payees to it, as desktop's Payee Settings lists them. */
  rules: PayeeRuleRow[];
  /** Some transaction, entered or scheduled, has the payee: its rules' Rename Existing may rename it. */
  used: boolean;
}

export interface PayeeRuleRow {
  id: string;
  operator: RuleOperator;
  operand: string;
}

/** A change in the history, newest first, with Undo or Redo. */
export type HistoryRow = Pick<Act, 'id' | 'at' | 'label' | 'undone' | 'blocked'> & {
  /** Undone or redone, and waiting to upload. */
  pending?: 'undo' | 'redo';
};

export interface BudgetData {
  /** Whose rules the numbers follow: YNAB 4's, or new YNAB's for a budget made on them (dollar-duty.json). */
  rules: Rules;
  accounts: Account[];
  /** Accounts desktop hid, with their balances but no register; shown in their own group. */
  hiddenAccounts: Account[];
  /** Working balances of the open accounts, on budget, off budget and all of them, as the Accounts tab totals them. */
  accountTotals: { onBudget: number; offBudget: number; all: number; hidden: number };
  /** Income first, then each master category's in desktop's order. */
  categories: Category[];
  /** Categories desktop moved under the Hidden master category, in their hidden order, names unmangled. */
  hiddenCategories: Category[];
  /** The master categories in desktop's order, empty ones too, each with its categories: what Edit Categories arranges. */
  groups: CategoryGroup[];
  /** By name, without transfer payees and the ones desktop hid. */
  payees: Payee[];
  /** The payees desktop hid (switched out of its list), by name, to show again. */
  hiddenPayees: Payee[];
  /** Oldest first: up to 48 back, and a year past this month. */
  months: Month[];
  /** The categories' targets (new YNAB's), by category id, as kept beside the budget; each month's progress is in its `targets`. */
  targets: Record<string, Target>;
  /**
   * The start of desktop's all-accounts register: every account's transactions, changes waiting applied and those
   * waiting to upload (`unsent`) included, newest first in its order, at least a page of them and whole days.
   * olderRows('all') reads on from its last row.
   */
  activity: Transaction[];
  /** The all-accounts register has rows past `activity`. */
  activityMore: boolean;
  /** Every uncleared transaction of the all-accounts register but the `unsent` ones, in its order, however old: what "N uncleared" lists. */
  uncleared: Transaction[];
  /** Every transaction of the all-accounts register waiting for review (Transaction.review) but the `unsent` ones, in its order, however old: what "N new" lists. */
  review: Transaction[];
  /** Every account's scheduled transactions, soonest first. */
  scheduled: Scheduled[];
  /** Transactions added on this phone and not uploaded yet, in the order they were added. */
  unsent: Transaction[];
  /** Transactions uploaded lately, newest first. */
  sent: Transaction[];
  history: HistoryRow[];
  /** How many changes wait to upload. */
  waiting: number;
  currency: Currency;
  /** The account a new transaction starts in: the default, else the one used last, else the first. */
  newTransactionAccount: string;
  /** Amounts in the budget that are not whole cents (paise), which desktop's own math would round: none in a sound budget. */
  irregular: string[];
  /** Days of Buffering (days-of-buffering.ts) as of today, when the budget was read with its day; absent otherwise. */
  daysOfBuffering?: DaysOfBufferingResult;
  /** The payee a new transaction most likely wants today (payee-prefill.ts), when read with today; absent otherwise. */
  payeeSuggestion?: PayeeSuggestion | null;
}

/** The payee a new transaction should start with. */
export interface PayeeSuggestion {
  id: string;
  name: string;
}

/** Days of Buffering, worked out (days-of-buffering.ts). */
export interface DaysOfBufferingResult {
  /** On-budget working balances summed. */
  balance: number;
  /** Eligible outflows, positive. */
  totalOutflow: number;
  averageDailyOutflow: number;
  /** Days in the divisor (Toolkit's availableDates). */
  daysOfBudgeting: number;
  /** Distinct days with an eligible outflow. */
  spendingDays: number;
  /** The figure in days, rounded as Toolkit rounds it; null with fewer than 15 spending days. */
  days: number | null;
}

/** A budget's categories as its full file lists them, before the diffs after it are in: names and order only. */
export interface Outline {
  categories: Category[];
  hiddenCategories: Category[];
  rules: Rules;
}
