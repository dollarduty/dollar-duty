// A transaction's fields as an agent types them (names or ids, "1234.56", yyyy-mm-dd), read against the open budget into
// what the editing rules (engine/edit) take. Nothing is written here. Each throws, saying which, on what it can't read.
import { type Account, type Draft, SPLIT, UNCATEGORIZED } from '../budget/model';
import type { BudgetView } from '../budget/session';
import type { Ledger } from '../budget/view';
import { type EditLists, type LineInput, type TransactionProblem, transactionDraft } from '../edit';
import { parseDay, parseSigned, resolveAccount, resolveCategory, resolvePayee } from './util';

export interface SplitInput {
  category?: string;
  amount: string | number;
  memo?: string;
  transferTo?: string;
}

export interface EditFields {
  account?: string;
  date?: string;
  payee?: string;
  category?: string;
  memo?: string;
  amount?: string | number;
  cleared?: boolean;
  splits?: SplitInput[];
  transferTo?: string;
}

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** What a split line may hold: any other name is a mistake that would otherwise be passed over in silence. */
const SPLIT_FIELDS = ['category', 'amount', 'memo', 'transferTo'];
/** What diff-statement's missing rows also carry, for passing them on as they are. */
const PASSED_OVER = ['row', 'reason'];

export function knownFields(o: object, fields: readonly string[], what: string): void {
  const unknown = Object.keys(o).filter((k) => !fields.includes(k) && !PASSED_OVER.includes(k));
  if (unknown.length)
    throw new Error(`${what} has no field ${unknown.map((k) => `“${k}”`).join(', ')}. Use: ${fields.join(', ')}.`);
}

export function problemMessage(problem: TransactionProblem): string {
  switch (problem) {
    case 'account':
      return 'Account not found in the budget';
    case 'date':
      return 'Invalid date';
    case 'transfer':
      return 'Transfer account not found in the budget';
    case 'amount':
      return 'Invalid amount';
    case 'split-transfer':
      return 'A split cannot also be a transfer';
    case 'unbalanced':
      return 'Split lines must add up to the transaction amount';
    case 'line-category':
      return 'A split line category was not found';
    case 'line-transfer':
      return 'A split line transfer account was not found';
  }
}

export function parsePayee(ledger: Ledger, raw: string | undefined): Draft['payee'] {
  const name = (raw ?? '').trim();
  if (!name) return null;
  const found = resolvePayee(ledger, name, { transfer: true });
  return found ? { id: found.id, name: found.name } : { id: null, name };
}

export function parseSplits(splits: SplitInput[] | undefined, view: BudgetView): LineInput[] | null {
  if (splits === undefined) return null;
  if (!Array.isArray(splits)) throw new Error('splits must be an array');
  return splits.map((line, i) => {
    knownFields(line, SPLIT_FIELDS, 'a split line');
    const categoryId =
      line.category !== undefined && String(line.category).trim() !== ''
        ? resolveCategory(view, String(line.category)).id
        : null;
    const amount = parseSigned(line.amount, view.currency, `split line ${i + 1} amount`);
    const transferTo =
      line.transferTo !== undefined && String(line.transferTo).trim() !== ''
        ? resolveAccount(view, String(line.transferTo)).id
        : null;
    return {
      id: null,
      categoryId,
      amount,
      memo: String(line.memo ?? ''),
      ...(transferTo ? { transferTo } : {}),
    };
  });
}

/** Whether an optional field was given anything. */
export const said = (value: string | undefined) => value !== undefined && String(value).trim() !== '';

/** The category an edit was given; null for none, which can be said in words. */
function editedCategory(view: BudgetView, typed: string): string | null {
  const q = String(typed).trim();
  if (!q || q.toLowerCase() === 'none') return null;
  const { id } = resolveCategory(view, q, { allowUncategorized: true });
  return id === UNCATEGORIZED ? null : id;
}

/**
 * The lines an edit was given, each kept as the old line in its place. Unlike parseSplits it reads a line's amount last:
 * which of two mistakes is told first depends on it.
 */
function editedLines(view: BudgetView, splits: SplitInput[], old: Draft['lines']): LineInput[] {
  return splits.map((line, i) => {
    knownFields(line, SPLIT_FIELDS, 'a split line');
    const categoryId = said(line.category) ? resolveCategory(view, String(line.category)).id : null;
    const transferTo = said(line.transferTo) ? resolveAccount(view, String(line.transferTo)).id : null;
    return {
      id: old?.[i]?.id ?? null,
      categoryId,
      amount: parseSigned(line.amount, view.currency, `split line ${i + 1} amount`),
      memo: String(line.memo ?? ''),
      transferTo,
    };
  });
}

/** An edited transaction's lines, null when it has none: those given, or the old ones unless a category was picked for the whole. */
function linesAfter(view: BudgetView, fields: EditFields, old: Draft['lines']): LineInput[] | null {
  if (fields.splits !== undefined) {
    if (!Array.isArray(fields.splits)) throw new Error('splits must be an array');
    return fields.splits.length ? editedLines(view, fields.splits, old) : null;
  }
  if (fields.category !== undefined || !old) return null;
  return old.map(({ transferAccountId, ...line }) => ({ ...line, transferTo: transferAccountId ?? null }));
}

function editedTransfer(view: BudgetView, typed: string): string | null {
  const q = String(typed).trim();
  return q && q.toLowerCase() !== 'none' ? resolveAccount(view, q).id : null;
}

/** `old` with the typed fields in place of its own, by the budget's rules. The first field that can't be read is the one told. */
export function editedDraft(old: Draft, fields: EditFields, view: BudgetView, ledger: Ledger, lists: EditLists): Draft {
  const accountId = fields.account === undefined ? old.accountId : resolveAccount(view, fields.account).id;
  const date = fields.date === undefined ? old.date : parseDay(fields.date);
  const payee = fields.payee === undefined ? old.payee : parsePayee(ledger, fields.payee);
  const memo = fields.memo === undefined ? old.memo : String(fields.memo);
  const amount = fields.amount === undefined ? old.amount : parseSigned(fields.amount, view.currency);
  const cleared = fields.cleared === undefined ? old.cleared : Boolean(fields.cleared);
  const categoryId = fields.category === undefined ? old.categoryId : editedCategory(view, fields.category);
  const lines = linesAfter(view, fields, old.lines);
  const transferTo = fields.transferTo === undefined ? old.transferAccountId : editedTransfer(view, fields.transferTo);
  const made = transactionDraft(
    {
      accountId,
      transferTo,
      date,
      amount,
      payee,
      categoryId: categoryId === SPLIT ? null : categoryId,
      memo,
      checkNumber: old.checkNumber,
      cleared,
      flag: old.flag,
      lines,
      wasSplit: Boolean(old.lines) && !lines,
    },
    lists,
  );
  if ('problem' in made) throw new Error(problemMessage(made.problem));
  return made.draft;
}

/** The fields an edit changes, with what each was and becomes. */
export function draftChanges(before: Draft, after: Draft): FieldChange[] {
  const out: FieldChange[] = [];
  const add = (field: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null))
      out.push({ field, before: a ?? null, after: b ?? null });
  };
  add('accountId', before.accountId, after.accountId);
  add('transferAccountId', before.transferAccountId, after.transferAccountId);
  add('date', before.date, after.date);
  add('amount', before.amount, after.amount);
  add(
    'payee',
    before.payee ? { id: before.payee.id, name: before.payee.name } : null,
    after.payee ? { id: after.payee.id, name: after.payee.name } : null,
  );
  add('categoryId', before.categoryId, after.categoryId);
  add('memo', before.memo, after.memo);
  add('cleared', before.cleared, after.cleared);
  add(
    'lines',
    before.lines?.map((l) => ({
      categoryId: l.categoryId,
      amount: l.amount,
      memo: l.memo,
      transferAccountId: l.transferAccountId ?? null,
    })) ?? null,
    after.lines?.map((l) => ({
      categoryId: l.categoryId,
      amount: l.amount,
      memo: l.memo,
      transferAccountId: l.transferAccountId ?? null,
    })) ?? null,
  );
  return out;
}

/** A draft as describeRow takes a row, for dry-run summaries. */
export function rowLike(
  draft: Draft,
  categories: { id: string; name: string }[],
  accounts: Account[],
): { date: string; payee: string; amount: number; category: string; memo: string; transferAccountName: string | null } {
  const cat = draft.lines?.length
    ? `Split (${draft.lines.length})`
    : (categories.find((c) => c.id === draft.categoryId)?.name ?? '');
  return {
    date: draft.date,
    payee: draft.payee?.name ?? '',
    amount: draft.amount,
    category: cat,
    memo: draft.memo,
    transferAccountName: draft.transferAccountId
      ? (accounts.find((a) => a.id === draft.transferAccountId)?.name ?? null)
      : null,
  };
}
