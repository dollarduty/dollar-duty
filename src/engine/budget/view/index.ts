// The budget read for the screens: its rows and figures with this device's waiting changes in, and what is searched,
// suggested and grouped from them. Reading only.
// The way in: the rest of the app imports this file, never the ones beside it (test/architecture.test.ts).
export { accountsByKind } from './account-kinds';
export { AGE_OF_MONEY_WORDS, ageMeasuredOn, dateOfMoney } from './age-of-money';
export { type CategoryGuess, guessCategory, guessReason } from './category-guess';
export {
  categoryMatches,
  escapeStep,
  matchPieces,
  narrowedWords,
  type NarrowedWords,
  searchTerms,
} from './category-search';
export { DAYS_OF_BUFFERING_WORDS, daysOfBufferingText } from './days-of-buffering';
export {
  chipWords,
  type ChipWords,
  CLEARED,
  hasTerm,
  joinTerms,
  RECONCILED,
  sameTerm,
  splitTerms,
  toggleTerm,
  UNCLEARED,
  withoutTerm,
} from './filter-terms';
export { foldAllShuts } from './fold-all';
export { type Ledger, ledgerOf, type LedgerTransaction, type RecordState } from './ledger';
export { type Figures, figuresOf, type Moved, whatMoved } from './moved';
export { enteredLinePayees, type LinePayees, linePayeesOf, type WaitingLinePayees, withWaiting } from './line-payees';
export { outlineOf } from './outline';
export { payeeCategory, payeeFill } from './payee-fill';
export { guessPayee } from './payee-prefill';
export { importedReminders, liveReminders, REMINDER_WORDS, reminderEntry } from './reminders';
export {
  categoryDisplayName,
  type KeptForSearch,
  parseSearch,
  runSearch,
  type Searchable,
  searchables,
  searchContext,
} from './search';
export { type SearchSuggestion, searchSuggestions, withSuggestion } from './suggest';
export {
  activityOrder,
  activityParts,
  type ActivityParts,
  categorySearch,
  linePayeesIn,
  type MonthRange,
  notSentIn,
  olderRows,
  type Page,
  readBudget,
  registerMonths,
  type Results,
  runningBalances,
  searchRows,
  waitingIn,
} from './view';
