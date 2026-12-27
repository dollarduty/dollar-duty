// The words that follow from whose rules a budget's numbers are on, YNAB 4's or new YNAB's, so the phone and desktop say
// the same thing. That is settled once, as the budget is made or imported (sync/rules-file.ts keeps it), and never changed.
import type { Rules } from '../core/math';
import { MONEY_WORDS, toBudgetWord } from './money-words';

export { MONEY_WORDS, toBudgetWord };

export const RULES_WORDS = {
  /** Where new YNAB's numbers can't be kept exactly but YNAB 4's can be used. */
  importInstead: { lead: 'This plan can still be imported on YNAB4’s numbers. This can’t be changed later.', button: 'Use YNAB4’s numbers' },
  /** The month summary's line for what later months have assigned, as new YNAB names it. */
  assignedLater: 'Assigned in Future Months',
  /** A pill overspent on a credit card, for screen readers and its tooltip. */
  creditOverspent: 'overspent on a credit card, owed on the card',
} as const;
