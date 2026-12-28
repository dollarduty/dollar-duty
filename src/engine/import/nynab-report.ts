// What an import from new YNAB's shape makes, and what it says of it: the check of every account, month and category against
// the source, and how its Ready to Assign becomes Available to Budget.
import type { FlagNames, PayeeModes } from '../budget/model';
import type { LoanTerms } from '../core/loans';
import type { ImportFormats } from '../core/nynab-types';
import type { Target } from '../core/targets';
import type { Entity } from '../sync';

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
  kind:
    | 'category'
    | 'card-payments'
    | 'uncategorized'
    | 'pre-ynab-debt'
    | 'source-only'
    | 'later-months'
    | 'card-debt'
    | 'source-gap'
    | 'held';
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
  counts: {
    accounts: number;
    categories: number;
    payees: number;
    transactions: number;
    schedules: number;
    months: number;
  };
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
  /** What the flags are called, by their colour here: kept beside the budget (sync/entries-file.ts), never in it. */
  flagNames: FlagNames;
  /** The payees split lines have of their own, by the line's id here: kept beside the budget (sync/entries-file.ts), never in it. */
  linePayees: Record<string, { payeeId: string; name: string }>;
  /** The schedules that only remind, by id here, from an app that has such (Actual): kept beside the budget (sync/entries-file.ts), never in it. Null from new YNAB, which enters every one. */
  reminders: string[] | null;
}
