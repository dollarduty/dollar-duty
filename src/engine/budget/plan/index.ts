// What a budget's plan asks and offers: targets, loans, Quick Budget and Auto-Assign, the filters and views of the Budget
// screen, and what is worked out from a month's figures. It reads the model's rows and changes nothing.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export {
  AUTO_ASSIGN_WORDS,
  type AutoAssign,
  autoAssignCell,
  autoAssignInputs,
  autoAssignMonthLabel,
  autoAssignOption,
  type AutoAssignOption,
  autoAssignOptions,
  autoAssignQuestion,
  cardsOwe,
  underfundedOf,
} from './auto-assign';
export { CARD_PAYMENT_WORDS, cardOfPayment, cardPayment, type CardPayment, paymentNote } from './card-payment';
export {
  chosenView,
  type CustomView,
  customViewId,
  type CustomViews,
  type CustomViewValue,
  isViewChoice,
  liveViews,
  newViewId,
  ORDER_KEY,
  VIEW_NAME_MAX,
  VIEW_WORDS,
  viewCategories,
  viewChoice,
  type ViewChoice,
  viewProblem,
} from './custom-views';
export { type FilterId, FILTERS, passesFilter, TARGET_FILTERS } from './filters';
export { futureWarningWords, negativeFutureMonth } from './future-warning';
export {
  freshLoanOffers,
  isLoanAccount,
  liveLoans,
  LOAN_WORDS,
  loanCharge,
  type LoanOffer,
  loanOffers,
  loanPaymentBy,
  loanPlan,
  type LoanPlan,
  type PlanPayoff,
  stillOffered,
  typedRate,
} from './loans';
export { barParts, type BarParts, progress } from './progress';
export {
  cellSuggestions,
  fromMonths,
  fromNumbers,
  historyMonths,
  monthFill,
  type QuickBudget,
  type Suggestion,
} from './quick-budget';
export { fillAdds, type QuickBudgetFill, quickBudgetFills } from './quick-budget-fills';
export { summaryLines, summaryPart } from './summary';
export {
  barWeeks,
  barWords,
  captionChunks,
  captionParts,
  describeTarget,
  keptTargets,
  liveTargets,
  ordinal,
  rowCaption,
  type RowCaption,
  TARGET_WORDS,
} from './targets';
