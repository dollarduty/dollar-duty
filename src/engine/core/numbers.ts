// The budget numbers' shapes, whichever rules they are worked out by (math.ts, math-nynab.ts).

export type Handling = 'AffectsBuffer' | 'Confined';

/** Whose rules the numbers follow: YNAB 4 desktop's (the file's own), or new YNAB's for a budget made on them. */
export type Rules = 'ynab4' | 'nynab';

export interface CategoryMonth {
  budgeted: number;
  /** Outflows, positive when money went out (desktop's `spent`). */
  spent: number;
  priorBalance: number;
  balance: number;
  /** Effective handling (explicit or inherited from the previous month). */
  handling: Handling;
  /** New YNAB's rules only: the part of a negative balance that is card spending nothing funded (it doesn't come out of Ready to Assign). */
  creditOverspent?: number;
  /** New YNAB's rules only, with creditOverspent: how much of it is on each card, by the card's account id. */
  creditCards?: Record<string, number>;
  /** New YNAB's rules only: card spending funded from this category (or, on a card's payment category, received), refunds taken off. */
  cardFunded?: number;
}

/**
 * What makes up a category's activity, one piece at a time (Activity's popover lists them): a transaction's lines in the
 * category, or, on new YNAB's rules, card spending funded from another category (`from`) moving into a card's payment
 * category. In minor units, positive when it adds to the category (the activity's own sign).
 */
export type ActivityPart = { transaction: string; amount: number } | { from: string; amount: number };
/** Told each part of each category's activity, by month (yyyy-mm). */
export type ActivityTrace = (month: string, categoryId: string, part: ActivityPart) => void;

export interface MonthNumbers {
  /** yyyy-mm */
  month: string;
  /** Income for this month (Immediate Income, desktop's supplementalIncome). */
  supplementalIncome: number;
  /** Income for next month received in the previous month. */
  deferredIncomeFromPreviousMonth: number;
  /** Income for next month received in this month. */
  deferredIncomeFromThisMonth: number;
  startingBuffer: number;
  totalBudgeted: number;
  totalSpent: number;
  totalCategoryBalance: number;
  /** Sum of negative balances that are not carried forward (they hit next month's buffer). */
  totalCarriedOverspending: number;
  /** Available to Budget. */
  available: number;
  endingBuffer: number;
  categories: Map<string, CategoryMonth>;
  /** New YNAB's rules only: what YNAB's screen takes from this month's Ready to Assign for later months: what they have assigned, up to what this month has. */
  laterAssigned?: number;
  /** New YNAB's rules only: income on cards, which YNAB's breakdown counts in and takes back out (view.ts fromDebt). */
  cardIncome?: number;
}

export interface AccountNumbers {
  cleared: number;
  uncleared: number;
  reconciled: number;
  working: number;
}

export interface BudgetNumbers {
  months: MonthNumbers[];
  accounts: Map<string, AccountNumbers>;
  /** Values that were not whole paise, which desktop would round step by step. */
  irregular: string[];
}
