// The kinds of value a change to the budget sets, field by field, and the shape of a change's facts.
import type { Handling } from '../../core/math';
import type { Frequency, Recurrence } from '../../core/schedule';
import type { AccountType } from '../../core/schema';
import type { Editing, Entity } from '../../sync';

/** A transaction as the person enters it. Ids are those of the budget's accounts, categories and payees. */
export interface Draft {
  accountId: string;
  /** Another account makes this a transfer: money goes there when the amount is negative, and comes from there when positive. */
  transferAccountId: string | null;
  /** yyyy-mm-dd */
  date: string;
  /** Negative for money out. */
  amount: number;
  /** A payee by name. The id is the payee picked, used while it exists. Ignored for a transfer. */
  payee: { id: string | null; name: string } | null;
  categoryId: string | null;
  memo: string;
  /** Its check number, free text as desktop keeps it; absent or '' for none. Never the other side of a transfer's. */
  checkNumber?: string;
  cleared: boolean;
  /** Reconciled as it is made, as desktop's reconciliation adjustment is. */
  reconciled?: true;
  flag: string | null;
  /** A split's lines, which make up its amount; its category is then desktop's Split. Absent or empty: not a split. */
  lines?: Line[];
  /**
   * Entered from a schedule on the day `on`: desktop's register enters one as
   * accepted, and its opening enters the due ones not yet accepted. Its split lines take desktop's ids, `<id>_<n>`.
   */
  entered?: { on: string; accepted: boolean };
}

/** A scheduled transaction as the person enters it: a transaction's fields, how often it comes, and its next date. */
export interface ScheduleDraft extends Omit<Draft, 'cleared' | 'reconciled' | 'entered'> {
  frequency: Frequency;
}

/** A line of a split, as desktop's split editor enters it. `id` is the line's while it is in the transaction; null for a new one. */
export interface Line {
  id: string | null;
  categoryId: string | null;
  amount: number;
  memo: string;
  /**
   * Another account makes the line a transfer: its other side is a transaction there,
   * `<line>_T_<n>`. Its category stays only when the money leaves the budget, as a transfer's does.
   */
  transferAccountId?: string;
  /**
   * A payee of the line's own, null for the transaction's; absent leaves it as it is. Kept beside the budget, never in it:
   * YNAB 4's lines have no place for one (changes/line-payees.ts).
   */
  payee?: { id: string | null; name: string } | null;
}

/** An account as the person adds it. Its starting balance is a transaction of its own. */
export interface AccountDraft {
  name: string;
  type: AccountType;
  onBudget: boolean;
}

/** The values an act can change. `tx` is a whole transaction: null before it is added, or after it is deleted. */
export interface Values {
  /** The budget's currency and the formats it writes amounts and dates in (budgetMetaData), as Budget Properties sets them. */
  budgetFormats: BudgetFormats;
  budgeted: number;
  /** A category's overspending handling in a month, as desktop keeps it; null when the month takes the month before's. */
  overspending: Handling | null;
  note: string;
  tx: Draft | null;
  /** A whole scheduled transaction: null before it is added, or after it is deleted or its one occurrence entered. */
  schedule: ScheduleDraft | null;
  recurrence: Recurrence;
  date: string;
  amount: number;
  memo: string;
  /** One side's only: desktop never copies a check number to the other side of a transfer. */
  checkNumber: string;
  cleared: boolean;
  /** Reconciled, as desktop's Finish Reconciling marks a cleared transaction; false leaves it cleared. */
  reconciled: boolean;
  /** Approved: desktop's accepted, false on one the scheduler or an import entered until it is reviewed. */
  accepted: boolean;
  flag: string | null;
  categoryId: string | null;
  /** The account a transaction or schedule is in (Register's Move to account). A transfer's other side follows it. */
  accountId: string;
  payee: Draft['payee'];
  /** A split's lines; empty when it isn't one. */
  lines: Line[];
  /** A whole account: null before it is added, or after it is deleted. */
  account: AccountDraft | null;
  accountName: string;
  accountNote: string;
  accountType: AccountType;
  hidden: boolean;
  accountOnBudget: boolean;
  /** Where the account is in desktop's list. */
  accountIndex: number;
  /** Deleted as desktop's Delete Account does; never brought back. */
  accountDeleted: boolean;
  /** When the account was last reconciled, and its reconciled balance then, as desktop's Finish Reconciling keeps them. */
  lastReconciled: LastReconciled;
  /** A whole category or master category: null before it is added, or after the add is undone. */
  category: CategoryDraft | null;
  master: { name: string } | null;
  categoryName: string;
  masterName: string;
  /** A category's or master category's own note. */
  categoryNote: string;
  /** Where a category is: its master category, its place there, and its name, which desktop changes as it hides one. */
  categoryPlace: CategoryPlace;
  masterIndex: number;
  /** A master category in the budget, or deleted as desktop deletes one once it hides the last of its categories. */
  masterLive: boolean;
  categoryDeleted: boolean;
  masterDeleted: boolean;
  payeeName: string;
  /** A payee made for a split's line; null before. It stays when the change is undone, as a transaction's does. */
  payeeMade: { name: string; categoryId: string | null } | null;
  /** Listed and autofilled: desktop's "Show in list". */
  payeeEnabled: boolean;
  /** Combined into the payee named, as desktop combines payees; never brought back. */
  payeeCombined: string | null;
  /** An import rule renaming what it matches to its payee: null before it is added, or once it is removed. */
  payeeRule: PayeeRule | null;
  /** The category a payee fills in (desktop's autofill category), or none. */
  payeeCategory: string | null;
  /** A transaction imported from a bank's file: null before it is imported, or after the import is undone. */
  imported: BankTx | null;
  /** Desktop's YNABID of an imported transaction, which a later import of the same file finds it by. */
  importId: string;
  /** The import matched to the transaction `userId` entered by hand, as one transaction; null when it isn't (desktop's Unmatch). */
  match: { userId: string } | null;
  /** A matched pair's copies of what was matched; none once it is approved, which keeps the pair as one. */
  matchedCopies: Entity[];
}

/**
 * What desktop's Budget Properties changes: the currency format, whose culture
 * also names the currency, and the date format. `currencyISOSymbol` is desktop's legacy currency code, read only where a
 * budget has no currency format; it goes with a change of currency, as it would name the old one.
 */
export interface BudgetFormats {
  currencyLocale: string;
  dateLocale: string;
  currencyISOSymbol: string | null;
}

export interface LastReconciled {
  /** yyyy-mm-dd, or null when never reconciled. */
  date: string | null;
  balance: number;
}

/** Desktop's StringOperator names, as payeeStringCondition entities keep them. */
export type RuleOperator = 'Contains' | 'Starts with' | 'Ends with' | 'Is';

export interface PayeeRule {
  /** Absent in rules logged before rules could be edited, which were all "Is". */
  operator?: RuleOperator;
  operand: string;
  payeeId: string;
}

/** A category as the person adds it: at the end of its master category. */
export interface CategoryDraft {
  name: string;
  masterId: string;
}

export interface CategoryPlace {
  masterId: string;
  index: number;
  name: string;
}

/**
 * One value an act changed: a field of the entity `key` ("MCB/<month>/<category>", "MB/<month>" or a transaction id).
 * A `relative` fact (money moved) changes the value by after − before, whatever it holds by the time it is written,
 * so desktop's own budgeting of the same cell meanwhile stays.
 */
export type Fact = {
  [F in keyof Values]: { key: string; field: F; before: Values[F]; after: Values[F]; relative?: true };
}[keyof Values];

/** A replica as the fields see it. */
export interface Ctx {
  replica: Editing;
  live(id: string): Entity | undefined;
  round(n: number): number;
  /** The payee by id while it exists, else by name; created when no payee has the name. */
  payee(p: Draft['payee'], categoryId: string | null): string | null;
  /** Names the step being applied, so a payee it creates gets the same id on the screens and in the upload. */
  readonly seed: string;
}

export interface Field<V> {
  /** What the budget holds now; undefined when the transaction is gone. */
  read(c: Ctx, id: string): V | undefined;
  same(a: V, b: V, c: Ctx): boolean;
  /** Writes `v`; returns why it can't be written, if it can't. */
  write(c: Ctx, id: string, v: V): string | undefined;
}

/** A transaction as an import writes it. */
export interface BankTx {
  accountId: string;
  date: string;
  amount: number;
  payee: { id: string | null; name: string } | null;
  categoryId: string | null;
  memo: string | null;
  checkNumber: string | null;
  /** The payee as the file named it, before any rule renamed it. */
  importedPayee: string | null;
  ynabId: string;
  fitId: string | null;
  lines: Line[] | null;
  /** A transfer to `accountId`, its other side written as `partnerId`. */
  transfer?: { accountId: string; partnerId: string } | null;
}

/** One thing the person changed, as the log keeps it. */
export interface Act {
  id: string;
  at: number;
  label: string;
  facts: Fact[];
  /** The person's last toggle undid it. */
  undone: boolean;
  /** Why the last undo or redo was refused. */
  blocked?: string;
  /** When the transaction it adds (or brings back) last reached the budget, and its id there. */
  sent?: { at: number; id: string };
}
