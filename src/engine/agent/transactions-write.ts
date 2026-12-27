// Writing transactions through the same Change path the screens use: validated with engine/edit, applied as this device,
// backed up before the first write, recorded in the sidecar undo log with reversing Changes.
import { type Account, type Category, type Draft, SPLIT, UNCATEGORIZED, roundAmount } from '../budget/model';
import type { BudgetView } from '../budget/session';
import type { Change } from '../budget/changes';
import type { Ledger, LedgerTransaction } from '../budget/view';
import {
  asksReconciled,
  type LineInput,
  type TransactionInput,
  type TransactionProblem,
  saveTransaction,
  transactionDraft,
  unitsOf,
} from '../edit';
import type { AgentContext, UndoAction } from './types';
import { importsOfOtherDevices, readSidecar, writeSidecar } from './sidecar';
import { madeSince, makeBatch, writeReport, backupBeforeWrite, syncAfterWrite } from './write-common';
import {
  accountList,
  daysBetween,
  defaultCleared,
  describeRow,
  editLists,
  parseDay,
  parseSigned,
  requireView,
  resolveAccount,
  resolveCategory,
  resolvePayee,
} from './util';

export interface SplitInput {
  category?: string;
  amount: string | number;
  memo?: string;
  transferTo?: string;
}

export interface AddTransactionRow {
  account: string;
  date: string;
  payee?: string;
  category?: string;
  memo?: string;
  amount: string | number;
  cleared?: boolean;
  splits?: SplitInput[];
  transferTo?: string;
  /**
   * Whether a transfer's side in the other account is cleared too; as this side by default, since a statement that shows
   * the money gone shows it has moved. False when the other account's own statement is still to come.
   */
  transferCleared?: boolean;
  /**
   * The bank's own id for the row (a reference or an OFX FITID), when the statement has one. It names the row exactly, so
   * a later statement with another identical same-day row isn't mistaken for this one.
   */
  importId?: string;
}

export interface AddTransactionsInput {
  rows: AddTransactionRow[];
  dryRun?: boolean;
}

export interface AddedRowReport {
  row: number;
  key: string;
  reason: string;
  account: string;
  date: string;
  payee: string;
  amount: number;
  category: string | null;
  transferTo: string | null;
  memo: string;
  cleared: boolean;
  splits: { category: string | null; amount: number; memo: string }[];
  status: 'added' | 'would-add';
  id?: string;
}

export interface SkippedRowReport {
  row: number;
  key: string;
  reason: string;
  account: string;
  date: string;
  payee: string;
  amount: number;
  existingTransactionId?: string;
}

export interface PossibleDuplicate {
  row: number;
  key: string;
  date: string;
  payee: string;
  amount: number;
  reason: string;
  matches: { id: string; date: string; payee: string; amount: number; category: string }[];
}

export interface AddTransactionsResult {
  summary: string;
  dryRun: boolean;
  added: AddedRowReport[];
  skipped: SkippedRowReport[];
  possibleDuplicates: PossibleDuplicate[];
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

/** What a row and a split line may hold: any other name is a mistake that would otherwise be passed over in silence. */
const ROW_FIELDS = [
  'account',
  'date',
  'amount',
  'payee',
  'category',
  'memo',
  'cleared',
  'transferTo',
  'transferCleared',
  'splits',
  'importId',
];
const SPLIT_FIELDS = ['category', 'amount', 'memo', 'transferTo'];
/** What diff-statement's missing rows also carry, for passing them on as they are. */
const PASSED_OVER = ['row', 'reason'];

function knownFields(o: object, fields: readonly string[], what: string): void {
  const unknown = Object.keys(o).filter((k) => !fields.includes(k) && !PASSED_OVER.includes(k));
  if (unknown.length)
    throw new Error(`${what} has no field ${unknown.map((k) => `“${k}”`).join(', ')}. Use: ${fields.join(', ')}.`);
}

function problemMessage(problem: TransactionProblem): string {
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

function parsePayee(ledger: Ledger, raw: string | undefined): Draft['payee'] {
  const name = (raw ?? '').trim();
  if (!name) return null;
  const found = resolvePayee(ledger, name, { transfer: true });
  return found ? { id: found.id, name: found.name } : { id: null, name };
}

function parseSplits(splits: SplitInput[] | undefined, view: BudgetView): LineInput[] | null {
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

/** A row that will be added: the change that adds it, and what is said of it. */
interface PlannedRow {
  rowIndex: number;
  key: string;
  change: Change;
  draft: Draft;
  report: AddedRowReport;
  possible: PossibleDuplicate[];
  /** Whether the other sides of its transfers are cleared. */
  clearOthers: boolean;
}

/** What the rows are read against: the budget, and what was imported before. */
interface RowsBook {
  view: BudgetView;
  ledger: Ledger;
  categories: Category[];
  lists: ReturnType<typeof editLists>;
  imported: (key: string) => { transactionId?: string } | undefined;
  /** How many rows of the same account, day and amount came before in this file. */
  occurrence: Map<string, number>;
  dryRun: boolean;
}

const said = (value: string | undefined) => value !== undefined && String(value).trim() !== '';
const plural = (n: number) => (n === 1 ? '' : 's');

/**
 * What names a row, so no later import adds it again: the bank's own id, or else its account, day and amount. Without
 * the bank's id, identical same-day rows are told apart by their order in the file, so a statement should cover whole
 * days (as banks' exports do).
 */
function importKey(row: AddTransactionRow, accountId: string, date: string, amount: number, book: RowsBook): string {
  const stem = `${accountId}|${date}|${unitsOf(amount, book.view.currency.digits)}`;
  const n = (book.occurrence.get(stem) ?? 0) + 1;
  book.occurrence.set(stem, n);
  const bankId = row.importId === undefined ? '' : String(row.importId).trim();
  return bankId ? `${accountId}|id|${bankId}` : `${stem}|${n}`;
}

/** The hand-entered transactions a new row may be the bank's copy of. */
function possibleDuplicatesOf(draft: Draft, report: AddedRowReport, book: RowsBook): PossibleDuplicate[] {
  const { digits } = book.view.currency;
  const matches = book.ledger.transactions
    .filter(
      (t) =>
        t.accountId === draft.accountId &&
        t.enteredByHand &&
        unitsOf(t.amount, digits) === unitsOf(draft.amount, digits) &&
        Math.abs(daysBetween(t.date, draft.date)) <= 3,
    )
    .map((t) => ({ id: t.id, date: t.date, payee: t.payee, amount: t.amount, category: t.category }));
  if (!matches.length) return [];
  const found =
    matches.length === 1 ? `hand-entered transaction ${matches[0].id}` : `${matches.length} hand-entered transactions`;
  return [
    {
      row: report.row,
      key: report.key,
      date: draft.date,
      payee: report.payee,
      amount: draft.amount,
      reason: `same account, amount and date within 3 days of ${found} (not skipped)`,
      matches,
    },
  ];
}

/** One row read: what adds it, or why it is skipped. Throws when it can't be read. */
function planRow(
  row: AddTransactionRow,
  rowNo: number,
  book: RowsBook,
): { add: PlannedRow } | { skip: SkippedRowReport } {
  const { view, ledger, categories } = book;
  knownFields(row, ROW_FIELDS, 'a transaction');
  const account = resolveAccount(view, String(row.account ?? ''));
  const date = parseDay(row.date, `row ${rowNo} date`);
  const amount = parseSigned(row.amount, view.currency, `row ${rowNo} amount`);
  const rounded = roundAmount(amount, view.currency.digits);
  const key = importKey(row, account.id, date, rounded, book);
  const existing = book.imported(key);
  if (existing) {
    return {
      skip: {
        row: rowNo,
        key,
        reason: `already imported as transaction ${existing.transactionId ?? '(unknown)'}`,
        account: account.name,
        date,
        payee: said(row.transferTo) ? '' : (parsePayee(ledger, row.payee)?.name ?? ''),
        amount: rounded,
        ...(existing.transactionId && { existingTransactionId: existing.transactionId }),
      },
    };
  }
  const transferTo = said(row.transferTo) ? resolveAccount(view, String(row.transferTo)) : null;
  const categoryId =
    row.category !== null && said(row.category) ? resolveCategory(view, String(row.category)).id : null;
  const splits = parseSplits(row.splits, view);
  const input: TransactionInput = {
    accountId: account.id,
    transferTo: transferTo?.id ?? null,
    date,
    amount,
    payee: transferTo ? null : parsePayee(ledger, row.payee),
    categoryId,
    memo: String(row.memo ?? ''),
    cleared: row.cleared === undefined ? defaultCleared(account) : Boolean(row.cleared),
    flag: null,
    lines: splits,
  };
  const made = transactionDraft(input, book.lists);
  if ('problem' in made) throw new Error(problemMessage(made.problem));
  const { draft } = made;
  const nameOf = (id: string) => categories.find((c) => c.id === id)?.name;
  const report: AddedRowReport = {
    row: rowNo,
    key,
    reason: 'new',
    account: account.name,
    date: draft.date,
    payee: transferTo ? `Transfer : ${transferTo.name}` : (draft.payee?.name ?? ''),
    amount: draft.amount,
    category: splits?.length ? `Split (${splits.length})` : categoryId ? (nameOf(categoryId) ?? null) : null,
    transferTo: transferTo?.name ?? null,
    memo: draft.memo,
    cleared: draft.cleared,
    splits:
      draft.lines?.map((l) => ({
        category: l.categoryId ? (nameOf(l.categoryId) ?? l.categoryId) : null,
        amount: l.amount,
        memo: l.memo,
      })) ?? [],
    status: book.dryRun ? 'would-add' : 'added',
  };
  return {
    add: {
      rowIndex: rowNo,
      key,
      change: saveTransaction(draft, null),
      draft,
      report,
      possible: possibleDuplicatesOf(draft, report, book),
      clearOthers: row.transferCleared ?? draft.cleared,
    },
  };
}

/** Every row read before any is written, so one that can't be read leaves the budget as it was. */
function planRows(rows: AddTransactionRow[], book: RowsBook): { planned: PlannedRow[]; skipped: SkippedRowReport[] } {
  const planned: PlannedRow[] = [];
  const skipped: SkippedRowReport[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNo = i + 1;
    if (!row || typeof row !== 'object') throw new Error(`Row ${rowNo}: expected an object`);
    try {
      const plan = planRow(row, rowNo, book);
      if ('skip' in plan) skipped.push(plan.skip);
      else planned.push(plan.add);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      throw new Error(message.startsWith(`Row ${rowNo}`) ? message : `Row ${rowNo}: ${message}`);
    }
  }
  return { planned, skipped };
}

function dryRunSummary(
  planned: PlannedRow[],
  skipped: SkippedRowReport[],
  possible: PossibleDuplicate[],
  f: (n: number) => string,
): string {
  return [
    `Dry run: would add ${planned.length}, skip ${skipped.length} already imported, flag ${possible.length} possible duplicate${plural(possible.length)}. Nothing written.`,
    ...planned.map(
      ({ report: r }) =>
        `  add row ${r.row}: ${r.date} ${r.account} ${r.payee || '(no payee)'} ${f(r.amount)}${r.category ? ` [${r.category}]` : ''}`,
    ),
    ...skipped.map((s) => `  skip row ${s.row}: ${s.date} ${s.payee || '(no payee)'} ${f(s.amount)} — ${s.reason}`),
    ...possible.flatMap((d) =>
      d.matches.map(
        (m) =>
          `  possible duplicate row ${d.row}: ${d.date} ${d.payee} ${f(d.amount)} ≈ ${m.date} ${m.payee} ${f(m.amount)} [${m.id}] — ${d.reason}`,
      ),
    ),
  ].join('\n');
}

function addedSummary(
  added: AddedRowReport[],
  skipped: SkippedRowReport[],
  possible: PossibleDuplicate[],
  f: (n: number) => string,
): string[] {
  return [
    `Added ${added.length} transaction${plural(added.length)}; skipped ${skipped.length} already imported${possible.length ? `; ${possible.length} possible duplicate${plural(possible.length)} flagged` : ''}.`,
    ...added.map(
      (a) =>
        `  added ${a.id}: ${a.date} ${a.account} ${a.payee || '(no payee)'} ${f(a.amount)}${a.category ? ` [${a.category}]` : ''}`,
    ),
    ...skipped.map((s) => `  skipped row ${s.row}: ${s.reason}`),
    ...possible.flatMap((d) =>
      d.matches.map(
        (m) =>
          `  possible duplicate row ${d.row}: matches hand-entered ${m.id} ${m.date} ${m.payee} ${f(m.amount)} (not skipped)`,
      ),
    ),
  ];
}

/** Adds one planned row to the budget; returns the transaction's id. Throws when the budget did not take it. */
function addPlanned(ctx: AgentContext, p: PlannedRow): string {
  const before = ctx.budget.ledger();
  const saved = ctx.budget.change(p.change);
  if (!saved.saved) throw new Error(`Row ${p.rowIndex} was not saved.`);
  const made = madeSince(ctx, before)
    .map(ctx.budget.ledger().transaction)
    .filter((t) => t !== undefined);
  const created = made.find((t) => t.accountId === p.draft.accountId && t.amount === p.draft.amount);
  if (!created) throw new Error(`Row ${p.rowIndex} was not added (the budget refused it).`);
  // The other side of a transfer, or of a split's transfer line, is made uncleared, as desktop makes one.
  const others = p.clearOthers ? made.filter((t) => t !== created && !t.cleared).map((t) => t.id) : [];
  if (others.length && !ctx.budget.change({ selection: others, set: { cleared: true } }).saved)
    throw new Error(`Row ${p.rowIndex}: the other side of its transfer was not cleared.`);
  return created.id;
}

export async function addTransactions(ctx: AgentContext, input: AddTransactionsInput): Promise<AddTransactionsResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const categories = [...view.categories, ...view.hiddenCategories];
  const lists = editLists(view, categories, accountList(view));
  if (!Array.isArray(input.rows)) throw new Error('Expected an array of transaction rows.');
  const sidecar = await readSidecar(ctx);
  // What this app imported on any computer: each keeps its own sidecar, and every one is read so none imports twice.
  const othersImports = await importsOfOtherDevices(ctx);
  const { planned, skipped } = planRows(input.rows, {
    view,
    ledger,
    categories,
    lists,
    imported: (key) => sidecar.imports[key] ?? othersImports[key],
    occurrence: new Map(),
    dryRun: Boolean(input.dryRun),
  });
  const possibleDuplicates = planned.flatMap((p) => p.possible);
  const { format } = view.currency;
  if (input.dryRun) {
    return {
      summary: dryRunSummary(planned, skipped, possibleDuplicates, format),
      dryRun: true,
      added: planned.map((p) => p.report),
      skipped,
      possibleDuplicates,
    };
  }
  if (!planned.length) {
    return {
      summary: `Added 0 rows; skipped ${skipped.length} already imported.`,
      dryRun: false,
      added: [],
      skipped,
      possibleDuplicates,
    };
  }

  const backup = await backupBeforeWrite(ctx, view);
  const added: AddedRowReport[] = [];
  const actions: UndoAction[] = [];
  for (const p of planned) {
    const id = addPlanned(ctx, p);
    added.push({ ...p.report, id, status: 'added' });
    actions.push({
      kind: 'change',
      change: { remove: id },
      description: `Remove added transaction ${id} (${p.report.date} ${p.report.payee || '(no payee)'} ${format(p.report.amount)})`,
    });
  }
  const summary = [
    ...addedSummary(added, skipped, possibleDuplicates, format),
    `Backup: ${backup.file} in ${backup.folder}`,
  ];
  const batch = makeBatch(ctx, 'add-transactions', summary[0], actions);
  const at = ctx.now?.() ?? new Date().toISOString();
  planned.forEach((p, i) => {
    sidecar.imports[p.key] = { batch: batch.id, at, transactionId: added[i].id };
  });
  sidecar.undo = [batch, ...sidecar.undo.filter((b) => b.id !== batch.id)];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary: summary.join('\n'),
    dryRun: false,
    added,
    skipped,
    possibleDuplicates,
    batch: batch.id,
    ...writeReport(false, backup, batch.id),
  };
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

export interface EditTransactionInput {
  id: string;
  fields: EditFields;
  dryRun?: boolean;
}

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface EditTransactionResult {
  summary: string;
  dryRun: boolean;
  id: string;
  changed: boolean;
  changes: FieldChange[];
  transaction?: {
    id: string;
    date: string;
    amount: number;
    payee: string;
    category: string;
    cleared: boolean;
    reconciled: boolean;
  };
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

function draftChanges(before: Draft, after: Draft): FieldChange[] {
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

export async function editTransaction(ctx: AgentContext, input: EditTransactionInput): Promise<EditTransactionResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const old = ledger.transaction(input.id);
  const oldDraft = ledger.draft(input.id);
  if (!old || !oldDraft) throw new Error(`Transaction not found: ${input.id}`);
  const accounts = accountList(view);
  const categories = [...view.categories, ...view.hiddenCategories];
  const lists = editLists(view, categories, accounts);
  const fields = input.fields ?? {};
  if (!Object.keys(fields).length)
    throw new Error(
      'No fields to change (use --date, --payee, --category, --memo, --amount, --cleared, --account, --transfer-to or --splits).',
    );
  const next: Draft = { ...oldDraft, ...(oldDraft.lines && { lines: oldDraft.lines.map((l) => ({ ...l })) }) };
  if (fields.account !== undefined) next.accountId = resolveAccount(view, fields.account).id;
  if (fields.date !== undefined) next.date = parseDay(fields.date);
  if (fields.payee !== undefined) next.payee = parsePayee(ledger, fields.payee);
  if (fields.memo !== undefined) next.memo = String(fields.memo);
  if (fields.amount !== undefined) next.amount = parseSigned(fields.amount, view.currency);
  if (fields.cleared !== undefined) next.cleared = Boolean(fields.cleared);
  const oldSplit = Boolean(oldDraft.lines);
  let wasSplit = false;
  if (fields.category !== undefined) {
    const q = String(fields.category).trim();
    if (!q || q.toLowerCase() === 'none' || q.toLowerCase() === 'uncategorized' || q.toLowerCase() === 'uncategorised')
      next.categoryId = null;
    else {
      const cat = resolveCategory(view, q, { allowUncategorized: true });
      next.categoryId = cat.id === UNCATEGORIZED ? null : cat.id;
    }
    if (oldSplit && fields.splits === undefined) {
      wasSplit = true;
      next.lines = undefined;
    }
  }
  if (fields.splits !== undefined) {
    if (!Array.isArray(fields.splits)) throw new Error('splits must be an array');
    if (fields.splits.length === 0) {
      wasSplit = oldSplit;
      next.lines = undefined;
    } else {
      const lines = fields.splits.map((line, i) => {
        knownFields(line, SPLIT_FIELDS, 'a split line');
        const categoryId =
          line.category !== undefined && String(line.category).trim() !== ''
            ? resolveCategory(view, String(line.category)).id
            : null;
        const transferTo =
          line.transferTo !== undefined && String(line.transferTo).trim() !== ''
            ? resolveAccount(view, String(line.transferTo)).id
            : null;
        return {
          id: oldDraft.lines?.[i]?.id ?? null,
          categoryId,
          amount: parseSigned(line.amount, view.currency, `split line ${i + 1} amount`),
          memo: String(line.memo ?? ''),
          ...(transferTo ? { transferAccountId: transferTo } : {}),
        };
      });
      next.lines = lines;
    }
  }
  if (fields.transferTo !== undefined) {
    const q = String(fields.transferTo).trim();
    next.transferAccountId = q && q.toLowerCase() !== 'none' ? resolveAccount(view, q).id : null;
  }
  const inputForEdit: TransactionInput = {
    accountId: next.accountId,
    transferTo: next.transferAccountId,
    date: next.date,
    amount: next.amount,
    payee: next.payee,
    categoryId: next.categoryId === SPLIT ? null : next.categoryId,
    memo: next.memo,
    checkNumber: next.checkNumber,
    cleared: next.cleared,
    flag: next.flag,
    lines:
      next.lines?.map((l) => ({
        id: l.id,
        categoryId: l.categoryId,
        amount: l.amount,
        memo: l.memo,
        transferTo: l.transferAccountId ?? null,
      })) ?? null,
    wasSplit,
  };
  const made = transactionDraft(inputForEdit, lists);
  if ('problem' in made) throw new Error(problemMessage(made.problem));
  const afterDraft = made.draft;
  const changes = draftChanges(oldDraft, afterDraft);
  if (!changes.length) {
    return {
      summary: `Nothing changed on transaction ${input.id}.`,
      dryRun: Boolean(input.dryRun),
      id: input.id,
      changed: false,
      changes: [],
    };
  }
  if (input.dryRun) {
    const lines = [
      `Dry run: would change transaction ${input.id} (${describeRow(rowLike(afterDraft, categories, accounts), view.currency)}):`,
    ];
    for (const c of changes) lines.push(`  ${c.field}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);
    lines.push('Nothing written.');
    return { summary: lines.join('\n'), dryRun: true, id: input.id, changed: true, changes };
  }
  // A reconciled row's amount, date, account and cleared state are what its account was reconciled with. The screens ask
  // before changing them (asksReconciled); an agent has no one to ask mid-command, so it leaves them to the person.
  if (
    old.reconciled &&
    (asksReconciled(
      { reconciled: true, amount: oldDraft.amount, date: oldDraft.date, accountId: oldDraft.accountId },
      afterDraft,
      view.currency,
    ) ||
      !afterDraft.cleared)
  )
    throw new Error(
      `Transaction ${input.id} is reconciled: its amount, date, account and cleared state stay as reconciled. Change them in Dollar Duty or YNAB4, which ask first; payee, category and memo can be edited here.`,
    );
  const forward = saveTransaction(afterDraft, {
    id: input.id,
    accountId: oldDraft.accountId,
    transferAccountId: oldDraft.transferAccountId,
  });
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change(forward);
  if (!saved.saved) throw new Error(`Transaction ${input.id} was not saved.`);
  const afterRow = ctx.budget.ledger().transaction(input.id);
  if (!afterRow) throw new Error(`Transaction ${input.id} is no longer in the budget.`);
  const afterHistory = ctx.budget.view().history[0]?.id;
  if (afterHistory === beforeHistory) {
    return {
      summary: `The budget did not change transaction ${input.id}.`,
      dryRun: false,
      id: input.id,
      changed: false,
      changes: [],
    };
  }
  if (afterRow.amount !== afterDraft.amount)
    throw new Error(`The budget did not keep the edited amount on ${input.id}.`);
  const reverse = saveTransaction(oldDraft, {
    id: input.id,
    accountId: afterDraft.accountId,
    transferAccountId: afterDraft.transferAccountId,
  });
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: reverse,
      description: `Restore transaction ${input.id} to ${describeRow({ date: oldDraft.date, payee: oldDraft.payee?.name ?? '', amount: oldDraft.amount, category: '', memo: oldDraft.memo, transferAccountName: null }, view.currency)}`,
    },
  ];
  const summary = [
    `Edited transaction ${input.id}:`,
    ...changes.map((c) => `  ${c.field}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`),
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'edit', `Edited transaction ${input.id}`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    id: input.id,
    changed: true,
    changes,
    transaction: {
      id: afterRow.id,
      date: afterRow.date,
      amount: afterRow.amount,
      payee: afterRow.payee,
      category: afterRow.category,
      cleared: afterRow.cleared,
      reconciled: afterRow.reconciled,
    },
    ...writeReport(false, backup, batch.id),
  };
}

// A small shape for describeRow in dry-run summaries.
function rowLike(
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

export interface CategorizeInput {
  ids: string[];
  category: string;
  dryRun?: boolean;
}

export interface CategorizeResult {
  summary: string;
  dryRun: boolean;
  category: { id: string | null; name: string };
  changed: { id: string; before: string | null; beforeName: string; date: string; payee: string; amount: number }[];
  skipped: { id: string; reason: string }[];
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

export async function categorize(ctx: AgentContext, input: CategorizeInput): Promise<CategorizeResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  if (!Array.isArray(input.ids) || !input.ids.length) throw new Error('Which transactions? Pass one or more ids.');
  const q = String(input.category ?? '').trim();
  const target =
    !q || q.toLowerCase() === 'none' || q.toLowerCase() === 'uncategorized' || q.toLowerCase() === 'uncategorised'
      ? null
      : resolveCategory(view, q, { allowUncategorized: true });
  const targetId = target === null || target.id === UNCATEGORIZED ? null : target.id;
  const targetName = targetId ? (target?.name ?? '') : 'no category';
  const accounts = accountList(view);
  const categories = [...view.categories, ...view.hiddenCategories];
  const chosen: LedgerTransaction[] = [];
  const skipped: { id: string; reason: string }[] = [];
  const seen = new Set<string>();
  for (const id of input.ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = ledger.transaction(id);
    if (!row) throw new Error(`Transaction not found: ${id}`);
    const account = accounts.find((a) => a.id === row.accountId);
    if (row.split) skipped.push({ id, reason: 'split transactions are categorized line by line (use edit --splits)' });
    else if (row.transferAccountId || (account && !account.onBudget))
      skipped.push({
        id,
        reason: row.transferAccountId ? 'transfers take no category' : 'off-budget accounts have no category',
      });
    else if ((row.categoryId ?? null) === targetId) skipped.push({ id, reason: 'already in that category' });
    else chosen.push(row);
  }
  const changedPreview = chosen.map((r) => ({
    id: r.id,
    before: r.categoryId,
    beforeName: r.category,
    date: r.date,
    payee: r.payee,
    amount: r.amount,
  }));
  if (input.dryRun) {
    const f = view.currency.format;
    const lines = [
      `Dry run: would categorize ${chosen.length} transaction${chosen.length === 1 ? '' : 's'} as ${targetName} (${categories.find((c) => c.id === targetId)?.name ?? targetName}). Nothing written.`,
      ...chosen.map(
        (r) =>
          `  ${r.id} ${r.date} ${r.payee || '(no payee)'} ${f(r.amount)}: ${r.category || '(none)'} → ${targetName}`,
      ),
      ...skipped.map((s) => `  skip ${s.id}: ${s.reason}`),
    ];
    return {
      summary: lines.join('\n'),
      dryRun: true,
      category: { id: targetId, name: targetName },
      changed: changedPreview,
      skipped,
    };
  }
  if (!chosen.length) {
    return {
      summary: `No transactions changed.${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.id} (${s.reason})`).join(', ')}` : ''}`,
      dryRun: false,
      category: { id: targetId, name: targetName },
      changed: [],
      skipped,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeCategory = new Map(chosen.map((r) => [r.id, r.categoryId ?? null]));
  const saved = ctx.budget.change({ selection: chosen.map((r) => r.id), set: { categoryId: targetId } });
  if (!saved.saved) throw new Error('The categorization was not saved.');
  const now = ctx.budget.ledger();
  const changed: CategorizeResult['changed'] = [];
  const skippedIds = new Set(skipped.map((s) => s.id));
  for (const row of chosen) {
    const after = now.transaction(row.id);
    if (!after || after.categoryId === beforeCategory.get(row.id)) {
      skipped.push({ id: row.id, reason: 'the budget did not change it' });
      skippedIds.add(row.id);
      continue;
    }
    changed.push({
      id: row.id,
      before: beforeCategory.get(row.id) ?? null,
      beforeName: row.category,
      date: row.date,
      payee: row.payee,
      amount: row.amount,
    });
  }
  if (!changed.length) {
    return {
      summary: `No transactions changed.${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.id} (${s.reason})`).join(', ')}` : ''}`,
      dryRun: false,
      category: { id: targetId, name: targetName },
      changed: [],
      skipped,
      ...writeReport(false, backup),
    };
  }
  const groups = new Map<string, { categoryId: string | null; ids: string[] }>();
  for (const c of changed) {
    const key = c.before ?? '';
    const g = groups.get(key) ?? { categoryId: c.before, ids: [] };
    g.ids.push(c.id);
    groups.set(key, g);
  }
  const actions: UndoAction[] = [...groups.values()].map((g) => ({
    kind: 'change',
    change: { selection: g.ids, set: { categoryId: g.categoryId } },
    description: `Restore ${g.ids.length === 1 ? `transaction ${g.ids[0]}` : `${g.ids.length} transactions`} to ${g.categoryId ? (categories.find((c) => c.id === g.categoryId)?.name ?? 'their earlier category') : 'no category'}`,
  }));
  const f = view.currency.format;
  const summary = [
    `Categorized ${changed.length} transaction${changed.length === 1 ? '' : 's'} as ${targetName}.`,
    ...changed.map(
      (c) =>
        `  ${c.id} ${c.date} ${c.payee || '(no payee)'} ${f(c.amount)}: ${c.beforeName || '(none)'} → ${targetName}`,
    ),
    ...skipped.map((s) => `  skip ${s.id}: ${s.reason}`),
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(
    ctx,
    'categorize',
    `Categorized ${changed.length} transaction${changed.length === 1 ? '' : 's'} as ${targetName}`,
    actions,
  );
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    category: { id: targetId, name: targetName },
    changed,
    skipped,
    ...writeReport(false, backup, batch.id),
  };
}
