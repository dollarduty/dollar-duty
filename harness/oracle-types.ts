// What the oracle reports and what it is asked to do, in a module with no Mac in it: the golden replay
// (test/golden.test.ts) and the comparison judges import these shapes without the program that
// builds and launches Adobe AIR. `Action` is the vocabulary a golden case records for the desktop-made changes.
//
// Amounts are in currency units, outflows negative; dates are yyyy-mm-dd; categories are "Master/Sub"; `type` is an
// AccountType name (Checking, Savings, Cash, ...).

export type Action =
  | {
      addAccount: {
        type: string;
        name: string;
        balance: number;
        date: string;
        onBudget?: boolean;
        /** An id a later action can name; a hash of this action by default. */
        id?: string;
      };
    }
  | {
      addTransaction: {
        account: string;
        date: string;
        payee: string;
        category: string | null;
        amount: number;
        id?: string;
      };
    }
  | { addTransfer: { account: string; date: string; to: string; amount: number; id?: string } }
  /** Lines' categories may also be "Income/ThisMonth" or "Income/NextMonth"; the parent's amount is the lines' total. */
  /** A line with `to` is a transfer to that account; one to an off-budget account may also have a category. */
  | {
      addSplit: {
        account: string;
        date: string;
        payee: string;
        lines: { category: string | null; to?: string; amount: number }[];
        id?: string;
      };
    }
  /**
   * The split editor saved: the lines as they now are, `keep` naming the old line (by position) each one was, so it keeps its
   * id. Desktop makes, changes or removes the other side of each transfer line (TransactionList.processTransferSubTransactions).
   */
  | {
      setSplit: {
        id: string;
        lines: { keep: number | null; category: string | null; to?: string; amount: number; memo: string | null }[];
      };
    }
  /** A scheduled split; a line with `to` is a transfer. */
  | {
      addScheduledSplit: {
        account: string;
        date: string;
        payee: string;
        frequency: string;
        lines: { category: string | null; to?: string; amount: number }[];
        id?: string;
      };
    }
  | { budget: { date: string; category: string; amount: number } }
  | {
      addSchedule: {
        account: string;
        date: string;
        payee: string;
        category: string | null;
        amount: number;
        frequency: string;
        id?: string;
      };
    }
  /** Changes nothing: its step's value is desktop's next `count` dates for the schedule and how often it falls from `start` to `end`, "d,d,...;n". */
  | { occurrences: { frequency: string; date: string; count: number; start: string; end: string } }
  /** A transaction edited on the register (`payee: null` only on a non-transfer; `cleared` sets Cleared or Uncleared). */
  | {
      editTransaction: {
        id: string;
        date: string;
        payee: string | null;
        category: string | null;
        amount: number;
        memo: string | null;
        cleared: boolean;
      };
    }
  | { deleteTransaction: { id: string } }
  /** One line of a split, by its position, as the split editor changes it; the parent takes the lines' total. */
  | { editSplitLine: { id: string; line: number; category: string | null; amount: number; memo: string | null } }
  | { deleteSplitLine: { id: string; line: number } }
  /** An account as its editor saves it; `hidden` is desktop's Close. */
  | { editAccount: { account: string; name: string; type: string; onBudget: boolean; hidden: boolean } }
  | { addCategory: { master: string; name: string; id?: string } }
  | { renameCategory: { category: string; name: string } }
  /** Desktop's hide: the category is moved under Hidden Categories with its mangled name. */
  | { hideCategory: { category: string } }
  | { moveCategory: { category: string; master: string } }
  /** Desktop's arrow in a category's pill: Confined keeps overspending in the category, AffectsBuffer lets it out. */
  | { setOverspending: { date: string; category: string; handling: 'Confined' | 'AffectsBuffer' } }
  /** The month's note, or a category's note in that month (`category: null` for the month). */
  | { note: { date: string; category: string | null; text: string } }
  | { addPayee: { name: string; category: string | null; amount: number; memo: string | null; id?: string } }
  /** A payee renamed, shown/hidden, and its autofill settings, as Payee Settings saves them. */
  | {
      editPayee: {
        name: string;
        rename: string;
        hidden: boolean;
        category: string | null;
        amount: number;
        memo: string | null;
      };
    }
  | {
      editSchedule: {
        id: string;
        date: string;
        payee: string;
        category: string | null;
        amount: number;
        frequency: string;
      };
    }
  /** "Enter in register now": the schedule's current occurrence becomes a transaction and the schedule moves on. */
  | { enterSchedule: { id: string } }
  | { deleteSchedule: { id: string } }
  /** "Skip this payment": the schedule's date moves on to the next occurrence. */
  | { skipSchedule: { id: string } };

export interface OracleStep {
  step: string;
  ok?: boolean;
  value?: string;
  error?: string;
}

export interface OracleAccount {
  /** The account's entityId (older oracle builds left it out). */
  id?: string;
  name: string;
  cleared: number;
  uncleared: number;
  working: number;
}

/** One month of desktop's monthly budgets, as its data model holds them. */
export interface OracleMonth {
  /** Desktop's spelling of a date, "Wed Jul 1 2026". */
  month: string;
  available: number;
  categories: unknown[];
  /** Desktop's own totals, kept in the report; the judges here do not use them. */
  totalBudgeted?: number;
  overspent?: number;
}

export interface OracleResult {
  accounts: OracleAccount[];
  months: OracleMonth[];
}
