// One set of editing rules for both views: what a typed amount means, when a split adds up, and the
// Change each act makes. No screen in sight; the phone (src/ui) and the desktop (src/desktop) both call this, so they
// can't disagree. test/edit/guard.test.ts keeps it the only place either view reads typed money or builds these Changes.
export { amountText, fromUnits, onPad, padText, typedAmount, typedSum, unitsOf } from './amount';
export { amountLeft, balanced, distribute, type Split, splitOf } from './split';
export {
  asksReconciled,
  type CellEdit,
  canSplit,
  cellChange,
  clearsOnEntry,
  type EditLists,
  editable,
  isDay,
  type LineInput,
  movesAccount,
  needsCategory,
  nextEntryDate,
  type OneTime,
  oneTime,
  type SplitLine,
  saveSchedule,
  saveTransaction,
  splitChange,
  stepCheckNumber,
  type TransactionInput,
  type TransactionProblem,
  transactionDraft,
  unsplitChange,
} from './transaction';
export { type HideOffer, hideOffer } from './hide';
export { autoAssignChange, autoAssignFills, budgetChange, categoryFills, budgetTo, type CellFill, cellFills, coverAmong, coverChange, coverDefault, coverFrom, coverOverbudget, editText, fromAvailable, type MoveLeg, moveChange, moveChanges, overspendingChange, quickBudgetChange, TO_BUDGET, toAvailable, underfundedChange } from './budget';
export { addAccountChange, adjustBalanceChange, clearedThrough, isLiability, reconcileChange, reconcileDifference, type Statement, statementBalance, typedBalance } from './account';
export { MATCH_WORDS, type Matches, reconcileMatches } from './reconcile-matches';
export { renamedBy, renameOf } from './payee';
export { currencyOfFormats, DATE_OPTIONS, dateFormatOf, FORMAT_WORDS, type Formats, formatsOf, NUMBER_OPTIONS, placementOptions, roundingWarning, usualFormats, withCurrency, withDates, withNumbers, ynab4Note } from './formats';
export { budgetOrder, DATE_ORDER_NAMES, defaultChoices, type FileAccount, readFiles, rememberAccount, rememberedAccount, startingChoices, type ImportChoices, importCategory, importChange, importResults, missingCategory, OUTCOME_NAMES, importPlan, importRows, rememberKey, swapsByItself, unmatchChange, ynabAmount } from './import';
export { accountLabel, DATE_ORDERS, type DateOrder, decodeImportFile, defaultOrder, type ImportFile, type ImportKind, importKind, ImportProblem, type RawAccount, readImportFile } from '../core/import-file';
export { dayKey, dayPlaceholder, numericDate, typedDay } from './dates';
export { NEW_BUDGET_CHOICES, type NewBudgetChoices, newBudget, newBudgetChoices, STARTER_CATEGORIES, STARTER_NAME, starterBudget } from './new-budget';
export { amountAsked, dayAsked, DAYS, dueAsked, everyFor, formOf, type TargetEvery, type TargetForm, targetOf, wholeAsked } from './target-form';
export { BANK_WORDS, type BankAccount, type BankAccountInfo, bankFileAccount, bankLabel, BankProblem, type BankState, claim, connectBank, connected, deviceStorage, disconnectBank, disconnected, fetchAccounts, importFromBank, linkAccount, linksOf, noteBankImport, type Pulled, pullForImport, readBank, refreshBank, setBankLink, writeBank } from './bank';
