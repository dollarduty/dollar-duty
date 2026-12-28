// What typing into Actual's transaction table does to the budget: each cell edited in place is one change of that one
// field ({ edit, set }); the new-transaction row is one { add }. The meaning is the phone's entry form's
// (src/ui/sheets/entry/entry-form.ts), which test/desktop/register.test.ts holds this to: the same act makes the same
// budget. Amounts are typed as Actual's Payment and Deposit (Outflow and Inflow here), each a sum the currency rounds.
import {
  type Account,
  type Category,
  type Currency,
  type Payee,
  roundAmount,
  type Transaction,
} from '../../engine/budget/model';
import type { Autofill, Change } from '../../engine/budget/changes';
import type { BudgetView } from '../../engine/budget/session';
import type { CardPayment } from '../../engine/budget/plan';
import { type CategoryGuess, guessCategory } from '../../engine/budget/view';
import { findAll, findCategories, findScore } from '../../engine/words/find';
import {
  amountLeft as engineAmountLeft,
  balanced as engineBalanced,
  distribute as engineDistribute,
  type SplitLine,
  saveTransaction,
  splitChange as engineSplitChange,
  type TransactionInput,
  type TransactionProblem,
  transactionDraft,
  amountText,
  typedAmount,
} from '../../engine/edit';

export type { SplitLine } from '../../engine/edit';

/** What the table needs of the budget. */
export type RegisterLists = Pick<BudgetView, 'accounts' | 'categories' | 'payees' | 'currency'> &
  Partial<Pick<BudgetView, 'groups'>>;

/** A payee as picked in the Payee cell: a payee (new when it has no id), or another account, which makes a transfer. */
export type PayeePick = { payee: { id: string | null; name: string } } | { transferTo: string };

/**
 * The signed amount after typing into Outflow or Inflow: money out is negative. Typing into one column clears the
 * other, as Actual's table does; an empty cell is 0.
 */
export function signedAmount(
  column: 'outflow' | 'inflow',
  text: string,
  currency: Pick<Currency, 'parse'>,
): number | null {
  const n = text.trim() === '' ? 0 : typedAmount(text, currency);
  if (n === null) return null;
  return column === 'outflow' ? -n : n;
}

/** The new-transaction row as typed. */
export interface NewRow {
  accountId: string;
  date: string;
  payee: PayeePick | null;
  memo: string;
  /** '' for none. */
  checkNumber: string;
  categoryId: string | null;
  /** The category was guessed for the payee (it fills in none of its own), shown as Suggested until one is picked. */
  categoryGuess?: CategoryGuess | null;
  outflow: string;
  inflow: string;
  cleared: boolean;
  /** The person set Cleared: picking another account no longer changes it. */
  clearedSet?: boolean;
  /** "Split Transaction" picked: the lines, which must add up to the amount before the row is added. */
  lines: SplitLine[] | null;
}

/** `cleared`: the row starts cleared (its account is Cash, clearsOnEntry). */
export function blankRow(accountId: string, date: string, cleared = false): NewRow {
  return {
    accountId,
    date,
    payee: null,
    memo: '',
    checkNumber: '',
    categoryId: null,
    outflow: '',
    inflow: '',
    cleared,
    lines: null,
  };
}

/** A payment to a card, filled in as far as it is known (engine/budget/plan/card-payment.ts), on the card's own register. */
export function paymentRow(payment: CardPayment, date: string, currency: Pick<Currency, 'digits' | 'decimal'>): NewRow {
  return {
    ...blankRow(payment.cardId, date),
    payee: payment.from ? { transferTo: payment.from } : null,
    inflow: payment.amount ? amountText(payment.amount, currency) : '',
  };
}

/** The row moved to `accountId`: Cleared follows that account (`clears`, clearsOnEntry) until the person sets it. */
export function moveRow(row: NewRow, accountId: string, clears: boolean): NewRow {
  return {
    ...row,
    accountId,
    cleared: row.clearedSet ? row.cleared : clears,
    payee: row.payee && 'transferTo' in row.payee && row.payee.transferTo === accountId ? null : row.payee,
  };
}

/** The new row's lines as a SplitDraft, the amount typed being what they must come to. */
export function rowSplit(row: NewRow, currency: Pick<Currency, 'parse'>): SplitDraft | null {
  return row.lines ? { total: amountOf(row, currency) ?? 0, lines: row.lines } : null;
}

/**
 * Picking a payee for a new transaction fills in what is still blank, as desktop's applyToNew does (and the phone's
 * pickPayee): the payee's category where the account is on budget, its memo and amount when those boxes are on.
 */
export function pickPayee(row: NewRow, pick: PayeePick, lists: RegisterLists, autofill: Autofill): NewRow {
  // A category suggested for the payee before stays with the new payee, unless that payee has a category of its own
  // (or the pick is a transfer, which takes no category).
  const known = 'payee' in pick && pick.payee.id ? lists.payees.find((p) => p.id === pick.payee.id) : undefined;
  const own = known?.autoFillCategoryId ? lists.categories.find((c) => c.id === known.autoFillCategoryId) : undefined;
  // A payee set to never fill one in gets none, guessed or left from the payee before.
  const never = known?.categorization === 'none';
  const next: NewRow = {
    ...row,
    payee: pick,
    ...(row.categoryGuess && (own || never || !('payee' in pick)) && { categoryId: null, categoryGuess: null }),
  };
  if (!('payee' in pick)) return next;
  if (known && autofill.memo && !row.memo.trim() && known.autoFillMemo) next.memo = known.autoFillMemo;
  if (known && autofill.amount && !row.outflow.trim() && !row.inflow.trim() && known.autoFillAmount) {
    const text = amountText(Math.abs(known.autoFillAmount), lists.currency);
    if (known.autoFillAmount > 0) next.inflow = text;
    else next.outflow = text;
  }
  const onBudget = lists.accounts.find((a) => a.id === row.accountId)?.onBudget !== false;
  if (next.categoryId || !autofill.category || !onBudget) return next;
  if (own) return { ...next, categoryId: own.id };
  // None of its own: a guess, never for a split, marked Suggested in the row.
  const guess = row.lines || never ? null : guessCategory(pick.payee.name, lists, pick.payee.id);
  return guess ? { ...next, categoryId: guess.categoryId, categoryGuess: guess } : next;
}

/** The words for why the new row can't be added yet. */
const PROBLEM_WORDS: Record<TransactionProblem, string> = {
  account: 'Pick an account.',
  date: 'Enter a date.',
  transfer: 'Transfer to another account.',
  amount: 'Enter an amount.',
  'split-transfer': 'A transfer can’t be split.',
  unbalanced: 'The lines don’t add up to the amount.',
  'line-category': 'Pick a category for each line.',
  'line-transfer': 'A line can’t transfer to the account it’s in.',
};

/** The row as engine/edit takes a transaction: its amount Inflow less Outflow, NaN when either isn't an amount. */
export function rowInput(row: NewRow, currency: Pick<Currency, 'parse'>): TransactionInput {
  const transferTo = row.payee && 'transferTo' in row.payee ? row.payee.transferTo : null;
  return {
    accountId: row.accountId,
    transferTo,
    date: row.date,
    amount: amountOf(row, currency) ?? NaN,
    payee: transferTo || !row.payee || !('payee' in row.payee) ? null : row.payee.payee,
    categoryId: row.categoryId,
    memo: row.memo,
    checkNumber: row.checkNumber,
    cleared: row.cleared,
    flag: null,
    lines: row.lines
      ? row.lines.map((l) => ({
          // A schedule's own lines keep theirs; a new transaction's have none.
          id: l.id,
          categoryId: l.categoryId,
          amount: l.amount,
          memo: l.memo,
          transferTo: l.transferAccountId ?? null,
          ...(l.payee !== undefined && { payee: l.payee }),
        }))
      : null,
  };
}

function amountOf(row: NewRow, currency: Pick<Currency, 'parse'>): number | null {
  const out = row.outflow.trim() ? typedAmount(row.outflow, currency) : 0;
  const into = row.inflow.trim() ? typedAmount(row.inflow, currency) : 0;
  return out === null || into === null ? null : into - out;
}

/** What the new row needs before it can be added: why not, or null when it can. */
export function rowProblem(row: NewRow, lists: RegisterLists): string | null {
  const made = transactionDraft(rowInput(row, lists.currency), lists);
  return 'problem' in made ? PROBLEM_WORDS[made.problem] : null;
}

/**
 * The new transaction the row makes: { add }, as the phone makes it. Null while the row can't be added (rowProblem
 * says why). `uncategorized` when the budget needs a category and none is picked, which both views ask about first.
 */
export function addChange(row: NewRow, lists: RegisterLists): { change: Change; uncategorized: boolean } | null {
  const made = transactionDraft(rowInput(row, lists.currency), lists);
  return 'problem' in made ? null : { change: saveTransaction(made.draft), uncategorized: made.uncategorized };
}

/** A choice in the Payee cell's list: payees by name, then the other accounts as transfers (Actual's PayeeAutocomplete). */
export type PayeeOption =
  | { kind: 'payee'; payee: Payee }
  | { kind: 'transfer'; account: Account }
  | { kind: 'new'; name: string };

export function payeeOptions(
  query: string,
  lists: RegisterLists,
  accountId: string | null,
  transfers: boolean,
): PayeeOption[] {
  const q = query.trim().toLowerCase();
  // Best match first (engine/words/find.ts), as the phone's Payee page finds them.
  const payees = findAll(lists.payees, q, (p) => p.name);
  const exact = payees.some((p) => findScore(p.name, q) === 0);
  const accounts = transfers
    ? lists.accounts.filter(
        (a) => a.id !== accountId && (!q || findScore(a.name, q) !== null || 'transfer'.startsWith(q)),
      )
    : [];
  return [
    ...(q && !exact ? [{ kind: 'new' as const, name: query.trim() }] : []),
    ...payees.map((payee) => ({ kind: 'payee' as const, payee })),
    ...accounts.map((account) => ({ kind: 'transfer' as const, account })),
  ];
}

/** The categories matching what was typed, grouped: in the budget's order (Income first), or best match first while searching. */
export function categoryOptions(query: string, lists: Pick<RegisterLists, 'categories'>): Category[] {
  return findCategories(lists.categories, query);
}

/**
 * A split being edited: the transaction's amount and its lines. Actual saves a split whose lines don't add up and shows
 * "Amount left"; the budget only keeps one that adds up, so the table holds the lines here until they do, and saves
 * each edit after that.
 */
export interface SplitDraft {
  /** The transaction's amount, signed: what the lines must come to. */
  total: number;
  lines: SplitLine[];
}

/** The lines to edit: a split's own, or, splitting a plain transaction, one line with its category and nothing assigned yet (Actual's splitTransaction). */
export function startSplit(t: Transaction): SplitDraft {
  if (t.lines)
    return {
      total: t.amount,
      lines: t.lines.map(({ id, categoryId, amount, memo, transferAccountId }) => ({
        id,
        categoryId,
        amount,
        memo,
        transferAccountId: transferAccountId ?? null,
      })),
    };
  return { total: t.amount, lines: [{ id: null, categoryId: t.categoryId, amount: 0, memo: '' }] };
}

/** What is still to assign to the lines: Actual's "Amount left". */
export function amountLeft(d: SplitDraft, currency: Pick<Currency, 'digits'>): number {
  return engineAmountLeft(
    d.total,
    d.lines.map((l) => l.amount),
    currency,
  );
}

export function balanced(d: SplitDraft, currency: Pick<Currency, 'digits'>): boolean {
  return engineBalanced(
    d.total,
    d.lines.map((l) => l.amount),
    currency,
  );
}

/** Actual's Distribute: what is left shared among the lines with nothing assigned (engine/edit's distribute). */
export function distribute(d: SplitDraft, currency: Pick<Currency, 'digits' | 'sign'>): SplitDraft {
  const amounts = engineDistribute(
    d.total,
    d.lines.map((l) => l.amount),
    d.lines.map((l) => currency.sign(l.amount) === 0),
    currency,
  );
  return { ...d, lines: d.lines.map((l, i) => ({ ...l, amount: amounts[i] })) };
}

/** A split's lines saved once they add up (engine/edit's splitChange). */
export function splitChange(
  t: Transaction,
  d: SplitDraft,
  lists: RegisterLists,
  anyway = false,
): Change | null | 'confirm' {
  return engineSplitChange(t, d.total, d.lines, lists, anyway);
}

/** Actual's Add Split: a line with nothing assigned. */
export function addLine(d: SplitDraft): SplitDraft {
  return { ...d, lines: [...d.lines, { id: null, categoryId: null, amount: 0, memo: '' }] };
}

export function removeLine(d: SplitDraft, index: number): SplitDraft {
  return { ...d, lines: d.lines.filter((_, i) => i !== index) };
}

export function editLine(
  d: SplitDraft,
  index: number,
  set: Partial<Pick<SplitLine, 'categoryId' | 'amount' | 'memo' | 'transferAccountId' | 'payee'>>,
): SplitDraft {
  return { ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, ...set } : l)) };
}

/**
 * A line typed into in the register. As YNAB 4's split editor does, a new amount on the last line that still leaves
 * some of the transaction to assign adds a blank line beneath it, for the rest.
 */
export function lineEdit(
  d: SplitDraft,
  index: number,
  set: Partial<Pick<SplitLine, 'categoryId' | 'amount' | 'memo' | 'transferAccountId' | 'payee'>>,
  currency: Pick<Currency, 'digits' | 'sign'>,
): SplitDraft {
  const next = editLine(d, index, set);
  const last = index === d.lines.length - 1;
  const newAmount = set.amount !== undefined && currency.sign(set.amount - d.lines[index].amount) !== 0;
  return last && newAmount && !balanced(next, currency) ? addLine(next) : next;
}

/** The figures over a register, as YNAB shows them: Cleared + Uncleared = Working, and the Reconciled part of Cleared. */
export interface RegisterBalances {
  cleared: number;
  uncleared: number;
  working: number;
  reconciled: number;
}

/**
 * One account's own balances, or (null) All accounts': the open accounts' added up in whole minor units, off budget
 * too, closed ones not. All accounts' working balance is the engine's total, the figure the sidebar shows beside it.
 */
export function registerBalances(
  view: Pick<BudgetView, 'accounts' | 'hiddenAccounts' | 'accountTotals' | 'currency'>,
  account: Account | null,
): RegisterBalances {
  if (account)
    return {
      cleared: account.cleared,
      uncleared: account.uncleared,
      working: account.balance,
      reconciled: account.reconciled,
    };
  // All accounts lists the closed ones' transactions, so its balances count them.
  const sum = (pick: (a: Account) => number) =>
    roundAmount(
      [...view.accounts, ...view.hiddenAccounts].reduce((s, a) => s + pick(a), 0),
      view.currency.digits,
    );
  return {
    cleared: sum((a) => a.cleared),
    uncleared: sum((a) => a.uncleared),
    working: roundAmount(view.accountTotals.all + view.accountTotals.hidden, view.currency.digits),
    reconciled: sum((a) => a.reconciled),
  };
}

/** YNAB 4's prompt in a category field a transaction doesn't need : a tracking account's own transactions. A transfer says Transfer. */
export const NO_CATEGORY = '(Category not needed)';

/**
 * A row's category as YNAB writes it: YNAB 4's "Group: Category", or (`short`, new YNAB's register) the category's name
 * alone; the engine's own words for income, a split, a transfer or none.
 */
export function categoryLabel(
  t: Pick<Transaction, 'categoryId' | 'category' | 'split' | 'transferAccountId'>,
  categories: readonly Category[],
  short = false,
): string {
  if (t.split || t.transferAccountId || !t.categoryId) return t.category;
  const c = categories.find((x) => x.id === t.categoryId);
  if (!c || c.income) return t.category;
  return short ? c.name : `${c.group}: ${c.name}`;
}

/**
 * An Outflow or Inflow column's width, from the longest figure it holds (`figures`, as drawn): room for that figure and
 * no more, so Payee and Category keep the rest. Never narrower than its name and a typed amount need, and never wider
 * than the largest amount desktop takes. A figure is never cut: each character is given more than a digit's width.
 */
export function amountColumnWidth(figures: readonly string[]): string {
  const longest = figures.reduce((n, f) => Math.max(n, f.length), 0);
  return `clamp(6rem, calc(${longest} * 0.56rem + 20px), 9.25rem)`;
}
