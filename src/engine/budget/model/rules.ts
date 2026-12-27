import { MONEY_WORDS, toBudgetWord } from './money-words';

export { MONEY_WORDS, toBudgetWord };

export const RULES_WORDS = {
  /** Where new YNAB's numbers can't be kept exactly but YNAB 4's can be used. */
  importInstead: {
    lead: 'This plan can still be imported on YNAB4’s numbers. This can’t be changed later.',
    button: 'Use YNAB4’s numbers',
  },
  /** The month summary's line for what later months have assigned, as new YNAB names it. */
  assignedLater: 'Assigned in Future Months',
  /** A pill overspent on a credit card, for screen readers and its tooltip. */
  creditOverspent: 'overspent on a credit card, owed on the card',
} as const;
