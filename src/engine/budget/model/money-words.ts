// What the budget calls its money, by its rules (rules.ts), kept apart so the view can read it without the rules' file.
import type { Rules } from '../../core/math';

/**
 * The budget's own words for its money, by its rules: YNAB 4's on YNAB 4's, new YNAB's on new YNAB's, so someone coming
 * from either reads what they know. The phone and the desktop both take them from here.
 */
export const MONEY_WORDS = {
  ynab4: {
    toBudget: 'Available to Budget',
    allAssigned: 'Available to Budget',
    overbudgeted: 'Overbudgeted',
    budgeted: 'Budgeted',
    income: 'Income for this month',
    incomeGroup: 'Income',
  },
  nynab: {
    toBudget: 'Ready to Assign',
    allAssigned: 'All Money Assigned',
    overbudgeted: 'Ready to Assign',
    budgeted: 'Assigned',
    income: 'Ready to Assign',
    incomeGroup: 'Inflow',
  },
} as const satisfies Record<
  Rules,
  { toBudget: string; allAssigned: string; overbudgeted: string; budgeted: string; income: string; incomeGroup: string }
>;

/** What a month's Available to Budget (or Ready to Assign) is called, below zero too. */
export const toBudgetWord = (rules: Rules | undefined, negative: boolean): string => {
  const w = MONEY_WORDS[rules ?? 'ynab4'];
  return negative ? w.overbudgeted : w.toBudget;
};

/**
 * The word for a month's figure in a header or a hero (the month card's and the phone's pill, the Assign sheet's hero): the
 * same as toBudgetWord, except that a zero Ready to Assign on new YNAB's rules is "All Money Assigned". `kind` comes from
 * balanceKind, so zero is the currency's own zero.
 */
export const toBudgetHeading = (rules: Rules | undefined, kind: 'neg' | 'zero' | 'pos'): string =>
  kind === 'zero' ? MONEY_WORDS[rules ?? 'ynab4'].allAssigned : toBudgetWord(rules, kind === 'neg');
