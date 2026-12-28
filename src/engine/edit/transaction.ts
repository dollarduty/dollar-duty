// A transaction as either view's editor makes it: the phone's entry sheet, the desktop's new-transaction row and
// Schedules editor, and the desktop's cells edited in place. The same act gives the same Change from either.
import type { BudgetView } from '../budget/session';
import type { Change } from '../budget/changes';
import type { Currency, Draft, Frequency, Line, Transaction } from '../budget/model';
import { splitOf } from './split';

/** What an editor needs of the budget. */
export type EditLists = Pick<BudgetView, 'accounts' | 'categories' | 'currency'>;

/**
 * Whether a new transaction entered in `account` starts cleared: in a Cash account, which has no bank to clear
 * against. Every other type starts uncleared, as YNAB 4 desktop enters one.
 */
export const clearsOnEntry = (account: { type: string } | undefined) => account?.type === 'Cash';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day, yyyy-mm-dd. */
export function isDay(text: string): boolean {
  if (!DAY.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number);
  const real = new Date(Date.UTC(y, m - 1, d));
  return real.getUTCFullYear() === y && real.getUTCMonth() === m - 1 && real.getUTCDate() === d;
}

/**
 * Whether a new transaction dated `date` may wait for its day as a one-time ("Once") schedule. Not one dated today or
 * before ('no'). One dated ahead may: by default on new YNAB's rules, as YNAB does, and 'offered' on YNAB 4's, which
 * enters it at once and counts it in the Working Balance.
 */
export type OneTime = 'no' | 'offered' | 'default';
export function oneTime(date: string, today: string, rules: BudgetView['rules'] | undefined): OneTime {
  if (!isDay(date) || date <= today) return 'no';
  return rules === 'nynab' ? 'default' : 'offered';
}

/** The date the next new transaction opens on after one dated `date`: the same day, but never one that would make it a schedule unasked. */
export const nextEntryDate = (date: string, today: string, rules: BudgetView['rules'] | undefined) =>
  oneTime(date, today, rules) === 'default' ? today : date;

/**
 * Whether the budget needs a category for a transaction in `accountId`: always on budget, except a transfer to another
 * budget account; off budget, only a transfer into the budget. Moving money between two budget accounts (or two
 * tracking accounts) doesn't touch the budget; moving it in or out of the budget does.
 */
export function needsCategory(
  accountId: string,
  transferTo: string | null,
  lists: Pick<EditLists, 'accounts'>,
): boolean {
  const account = lists.accounts.find((a) => a.id === accountId);
  if (!transferTo) return account?.onBudget !== false;
  const other = lists.accounts.find((a) => a.id === transferTo);
  return Boolean(other) && other?.onBudget !== account?.onBudget;
}

/** A split's line as an editor has it: its amount signed, null while blank (the phone's one blank line takes what is left). */
export interface LineInput {
  id: string | null;
  categoryId: string | null;
  amount: number | null;
  memo: string;
  /** Another account makes the line a transfer there. */
  transferTo?: string | null;
  /** A payee of its own, null for the transaction's; absent leaves it as it is. */
  payee?: { id: string | null; name: string } | null;
}

/** A transaction as an editor has it, before the budget's rules. */
export interface TransactionInput {
  accountId: string;
  /** The other account, for a transfer. */
  transferTo: string | null;
  date: string;
  /** Signed: negative for money out. NaN when what was typed isn't an amount. */
  amount: number;
  payee: { id: string | null; name: string } | null;
  categoryId: string | null;
  memo: string;
  /** Its check number; absent leaves it as it is. Never the other side of a transfer's. */
  checkNumber?: string;
  cleared: boolean;
  flag: string | null;
  /** A split's lines; null when it isn't one. */
  lines: LineInput[] | null;
  /** It was a split: saved without lines, it becomes a plain one. */
  wasSplit?: boolean;
}

/** Why a transaction can't be saved yet. The views word it. */
export type TransactionProblem =
  | 'account'
  | 'date'
  | 'transfer'
  | 'amount'
  | 'split-transfer'
  | 'unbalanced'
  | 'line-category'
  | 'line-transfer';

const known = (lists: Pick<EditLists, 'categories'>, id: string | null) =>
  id === null || lists.categories.some((c) => c.id === id);

/** A split line's transfer goes to another account of the budget, or there is none. */
const lineTargetOk = (lists: Pick<EditLists, 'accounts'>, accountId: string, to: string | null | undefined) =>
  !to || (to !== accountId && lists.accounts.some((a) => a.id === to));

/**
 * The category a split line keeps: a transfer line has one only when its money leaves the budget (on budget to off), as
 * a transfer does; the budget drops any other.
 */
export function lineCategory(
  lists: Pick<EditLists, 'accounts'>,
  accountId: string,
  to: string | null | undefined,
  categoryId: string | null,
): string | null {
  return !to || needsCategory(accountId, to, lists) ? categoryId || null : null;
}

/**
 * The transaction an editor describes, for { add } or { edit, set } (the budget keeps only what differs): the
 * category kept only where the budget needs one and it isn't a split, no payee for a transfer. `uncategorized` when
 * the budget needs a category and none is picked, which both views ask about first.
 */
export function transactionDraft(
  input: TransactionInput,
  lists: EditLists,
): { draft: Draft; uncategorized: boolean } | { problem: TransactionProblem } {
  if (!lists.accounts.some((a) => a.id === input.accountId)) return { problem: 'account' };
  if (!isDay(input.date)) return { problem: 'date' };
  const transferTo = input.transferTo;
  if (transferTo !== null && (transferTo === input.accountId || !lists.accounts.some((a) => a.id === transferTo)))
    return { problem: 'transfer' };
  if (!Number.isFinite(input.amount)) return { problem: 'amount' };
  const split = input.lines
    ? splitOf(
        input.amount,
        input.lines.map((l) => l.amount),
        lists.currency,
      )
    : null;
  if (split && input.lines) {
    if (transferTo) return { problem: 'split-transfer' };
    if (!split.balanced) return { problem: 'unbalanced' };
    if (!input.lines.every((l) => known(lists, l.categoryId))) return { problem: 'line-category' };
    if (!input.lines.every((l) => lineTargetOk(lists, input.accountId, l.transferTo)))
      return { problem: 'line-transfer' };
  }
  const needs = needsCategory(input.accountId, transferTo, lists);
  const category =
    needs && !split && input.categoryId ? lists.categories.find((c) => c.id === input.categoryId) : undefined;
  const lines =
    split && input.lines
      ? input.lines.map((l, i) => ({
          id: l.id,
          categoryId: lineCategory(lists, input.accountId, l.transferTo, l.categoryId),
          amount: split.amounts[i],
          memo: l.memo,
          ...(l.transferTo ? { transferAccountId: l.transferTo } : l.payee !== undefined && { payee: l.payee }),
        }))
      : input.wasSplit && !transferTo
        ? []
        : undefined;
  const draft: Draft = {
    accountId: input.accountId,
    transferAccountId: transferTo,
    date: input.date,
    amount: input.amount,
    payee: transferTo ? null : input.payee,
    categoryId: category?.id ?? null,
    memo: input.memo,
    ...(input.checkNumber !== undefined && { checkNumber: input.checkNumber.trim() }),
    cleared: input.cleared,
    flag: input.flag || null,
    ...(lines && { lines }),
  };
  return { draft, uncategorized: needs && !category && !split };
}

/** The Change that saves a draft: a new transaction, or an edit of `original`. */
export function saveTransaction(
  draft: Draft,
  original?: (Pick<Transaction, 'id'> & Partial<Pick<Transaction, 'accountId' | 'transferAccountId'>>) | null,
): Change {
  if (!original) return { add: draft };
  // Another account picked for it moves it there (Move to account), saved with the rest as one change. A transfer is
  // edited from either side, so its account says which side, not where to move it.
  if (original.accountId && !original.transferAccountId && draft.accountId !== original.accountId) {
    // A move to another account keeps the category; a tracking account's draft has none, which isn't a choice to clear it.
    const { categoryId, ...rest } = draft;
    return {
      edit: original.id,
      set: { ...rest, accountId: original.accountId, ...(categoryId !== null && { categoryId }) },
      moveTo: draft.accountId,
    };
  }
  return { edit: original.id, set: draft };
}

/** Whether saving this draft moves the transaction to another account (see `saveTransaction`). */
export function movesAccount(
  draft: Pick<Draft, 'accountId'>,
  original: Pick<Transaction, 'accountId' | 'transferAccountId'> | null | undefined,
): boolean {
  return Boolean(original && !original.transferAccountId && draft.accountId !== original.accountId);
}

/** The Change that saves a draft as a scheduled transaction (without cleared): a new one, or an edit of `existing`. */
export function saveSchedule(draft: Draft, frequency: Frequency, existing?: Pick<Transaction, 'id'> | null): Change {
  // A schedule has no check number: desktop's scheduled register has no Check column.
  const { cleared: _, reconciled: __, checkNumber: ___, ...fields } = draft;
  return existing
    ? { editSchedule: existing.id, set: { ...fields, frequency } }
    : { addSchedule: { ...fields, frequency } };
}

/**
 * A reconciled transaction whose amount or date would change: desktop asks first. A
 * transfer edited from its other side has the amount the other way round.
 */
export function asksReconciled(
  original: Pick<Transaction, 'reconciled' | 'amount' | 'date' | 'accountId'> | null | undefined,
  draft: Pick<Draft, 'amount' | 'date' | 'accountId'>,
  currency: Pick<Currency, 'sign'>,
): boolean {
  if (!original?.reconciled) return false;
  const was = draft.accountId === original.accountId ? original.amount : -original.amount;
  return draft.date !== original.date || currency.sign(draft.amount - was) !== 0;
}

/** One cell's new value, edited in place. */
export type CellEdit =
  | { date: string }
  | { payee: { id: string | null; name: string } | null }
  | { memo: string }
  | { checkNumber: string }
  | { categoryId: string | null }
  /** Signed: negative for an Outflow, positive for an Inflow. */
  | { amount: number }
  | { cleared: boolean }
  | { flag: string | null };

/**
 * CheckNumberField's keys: up (Up or +) one more, or the account's next when empty; down one less, never below 1;
 * 'next' (Alt-N) the account's next. Text that isn't a number stays as it is.
 */
export function stepCheckNumber(text: string, step: 'up' | 'down' | 'next', next: number): string {
  if (step === 'next' || !text.trim()) return String(next);
  const n = Number.parseInt(text, 10);
  if (Number.isNaN(n)) return text;
  return String(step === 'up' ? Math.max(n, 0) + 1 : Math.max(n - 1, 1));
}

/** Whether a transaction can be split: never a transfer. */
export function canSplit(t: Pick<Transaction, 'transferAccountId'>): boolean {
  return !t.transferAccountId;
}

/**
 * Which cells of a row can be typed into. A transfer keeps its payee. A split's amount is typed into its lines; a
 * category picked for it makes it plain. The other side of a split's transfer line has its amount (and category)
 * changed in the split.
 */
export function editable(t: Transaction, lists: Pick<EditLists, 'accounts'>) {
  const transfer = Boolean(t.transferAccountId);
  const splitOk = !t.split || canSplit(t);
  return {
    date: true,
    payee: !transfer,
    memo: true,
    category: splitOk && !t.splitLine && needsCategory(t.accountId, t.transferAccountId, lists),
    amount: splitOk && !t.splitLine,
    cleared: !t.reconciled,
  };
}

/**
 * The change one cell's edit makes, or null when it changes nothing or can't be made. A reconciled transaction's amount
 * or date changes only `anyway`, after the person confirms, as desktop asks first.
 */
export function cellChange(
  t: Transaction,
  edit: CellEdit,
  lists: EditLists,
  anyway = false,
): Change | null | 'confirm' {
  const can = editable(t, lists);
  const { currency } = lists;
  if ('date' in edit) {
    if (!isDay(edit.date) || edit.date === t.date) return null;
    if (t.reconciled && !anyway) return 'confirm';
    return { edit: t.id, set: { date: edit.date } };
  }
  if ('payee' in edit) {
    if (!can.payee) return null;
    const name = edit.payee?.name.trim() ?? '';
    if (name === t.payee && (edit.payee?.id ?? null) === (name ? t.payeeId : null)) return null;
    return { edit: t.id, set: { payee: name ? { id: edit.payee?.id ?? null, name } : null } };
  }
  if ('memo' in edit) {
    return edit.memo.trim() === (t.memo ?? '').trim() ? null : { edit: t.id, set: { memo: edit.memo } };
  }
  if ('checkNumber' in edit) {
    return edit.checkNumber.trim() === (t.checkNumber ?? '')
      ? null
      : { edit: t.id, set: { checkNumber: edit.checkNumber.trim() } };
  }
  if ('categoryId' in edit) {
    if (t.split) return can.category ? unsplitChange(t, edit.categoryId, lists) : null;
    if (!can.category || edit.categoryId === t.categoryId) return null;
    if (!known(lists, edit.categoryId)) return null;
    return { edit: t.id, set: { categoryId: edit.categoryId } };
  }
  if ('amount' in edit) {
    // A split's amount follows its lines: splitChange saves it.
    if (t.split || !can.amount || !Number.isFinite(edit.amount) || currency.sign(edit.amount - t.amount) === 0)
      return null;
    if (t.reconciled && !anyway) return 'confirm';
    return { edit: t.id, set: { amount: edit.amount } };
  }
  if ('cleared' in edit) {
    return !can.cleared || edit.cleared === t.cleared ? null : { edit: t.id, set: { cleared: edit.cleared } };
  }
  return (edit.flag || null) === (t.flag || null) ? null : { edit: t.id, set: { flag: edit.flag || null } };
}

/** A split's line being edited: its amount signed. */
export interface SplitLine {
  id: string | null;
  categoryId: string | null;
  amount: number;
  memo: string;
  /** Another account makes the line a transfer there. */
  transferAccountId?: string | null;
  /** A payee picked for the line, null for the transaction's; absent leaves it as it is. */
  payee?: { id: string | null; name: string } | null;
}

/**
 * The change that saves a split's lines against `total` once they add up: { edit, set: { lines } }, the amount
 * following them. Null while they don't, or when nothing differs; 'confirm' when a reconciled transaction's amount
 * would change.
 */
export function splitChange(
  t: Transaction,
  total: number,
  lines: readonly SplitLine[],
  lists: EditLists,
  anyway = false,
): Change | null | 'confirm' {
  const { currency } = lists;
  const split = splitOf(
    total,
    lines.map((l) => l.amount),
    currency,
  );
  if (!canSplit(t) || !split.balanced) return null;
  if (!lines.every((l) => known(lists, l.categoryId) && lineTargetOk(lists, t.accountId, l.transferAccountId)))
    return null;
  const kept = lines.map(
    (l, i): Line => ({
      id: l.id,
      categoryId: lineCategory(lists, t.accountId, l.transferAccountId, l.categoryId),
      amount: split.amounts[i],
      memo: l.memo,
      ...(l.transferAccountId
        ? { transferAccountId: l.transferAccountId }
        : l.payee !== undefined && { payee: l.payee }),
    }),
  );
  const same =
    t.lines?.length === kept.length &&
    t.lines.every((l, i) => {
      const n = kept[i];
      return (
        l.id === n.id &&
        n.payee === undefined &&
        l.categoryId === n.categoryId &&
        (l.transferAccountId ?? null) === (n.transferAccountId ?? null) &&
        currency.sign(l.amount - n.amount) === 0 &&
        l.memo === n.memo.trim()
      );
    });
  if (same) return null;
  if (t.reconciled && currency.sign(total - t.amount) !== 0 && !anyway) return 'confirm';
  return { edit: t.id, set: { lines: kept } };
}

/** Picking a category for a split makes it a plain transaction again, in that category. */
export function unsplitChange(
  t: Transaction,
  categoryId: string | null,
  lists: Pick<EditLists, 'categories'>,
): Change | null {
  if (!t.split || !canSplit(t)) return null;
  if (!known(lists, categoryId)) return null;
  return { edit: t.id, set: { lines: [], categoryId } };
}
