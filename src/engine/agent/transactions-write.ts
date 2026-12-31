// Writing transactions through the same Change path the screens use: validated with engine/edit, applied as this device,
// backed up before the first write, recorded in the sidecar undo log with reversing Changes.
import { type Account, type Category, type Draft, UNCATEGORIZED, roundAmount } from '../budget/model';
import type { BudgetView } from '../budget/session';
import type { Change } from '../budget/changes';
import type { Ledger, LedgerTransaction } from '../budget/view';
import {
  asksReconciled,
  needsCategory,
  type TransactionInput,
  saveTransaction,
  transactionDraft,
  unitsOf,
} from '../edit';
import type { AgentContext, UndoAction } from './types';
import { importsOfOtherDevices, readSidecar } from './sidecar';
import { allOrNone, beginWrite, finishWrite, madeSince, makeBatch, writeReport } from './write-common';
import {
  draftChanges,
  type EditFields,
  editedDraft,
  type FieldChange,
  knownFields,
  parsePayee,
  parseSplits,
  problemMessage,
  rowLike,
  said,
  type SplitInput,
} from './transaction-fields';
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
} from './util';

export type { EditFields, FieldChange, SplitInput };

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

/** What a row may hold (see knownFields). */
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
function handEnteredMatches(draft: Draft, book: RowsBook): LedgerTransaction[] {
  const { digits } = book.view.currency;
  return book.ledger.transactions.filter(
    (t) =>
      t.accountId === draft.accountId &&
      t.enteredByHand &&
      unitsOf(t.amount, digits) === unitsOf(draft.amount, digits) &&
      Math.abs(daysBetween(t.date, draft.date)) <= 3,
  );
}

/** Under a month, so that an ordinary monthly payment is not flagged. */
const REPEAT_DAYS = 25;

/** The account a transfer's money goes to; null when it is no transfer. */
function receivingAccount(t: Pick<Draft, 'accountId' | 'transferAccountId' | 'amount'>): string | null {
  if (!t.transferAccountId) return null;
  return t.amount < 0 ? t.transferAccountId : t.accountId;
}

function samePayee(draft: Draft, t: LedgerTransaction): boolean {
  const { id, name } = draft.payee ?? { id: null, name: '' };
  if (id !== null && id === t.payeeId) return true;
  return name !== '' && name.toLowerCase() === t.payee.toLowerCase();
}

/**
 * Transactions, in any account, that may be the same payment made or entered before: the same amount within REPEAT_DAYS,
 * and either a transfer to the same account or, when neither is a transfer, the same payee. The equal sign picks one side
 * of a transfer.
 */
function repeatMatches(draft: Draft, book: RowsBook): LedgerTransaction[] {
  const { digits } = book.view.currency;
  const receiving = receivingAccount(draft);
  return book.ledger.transactions.filter(
    (t) =>
      unitsOf(t.amount, digits) === unitsOf(draft.amount, digits) &&
      Math.abs(daysBetween(t.date, draft.date)) <= REPEAT_DAYS &&
      (receiving ? receivingAccount(t) === receiving : !t.transfer && samePayee(draft, t)),
  );
}

/** Why a row is flagged, naming the rule each match was found by. */
function duplicateReason(draft: Draft, hand: LedgerTransaction[], repeats: LedgerTransaction[]): string {
  const clauses: string[] = [];
  if (hand.length) {
    const found =
      hand.length === 1 ? `hand-entered transaction ${hand[0].id}` : `${hand.length} hand-entered transactions`;
    clauses.push(`same account, amount and date within 3 days of ${found}`);
  }
  if (repeats.length) {
    const shared = draft.transferAccountId ? 'same receiving account' : 'same payee';
    const ids = repeats.map((t) => t.id).join(', ');
    clauses.push(
      `same amount, ${shared} and date within ${REPEAT_DAYS} days of transaction${plural(repeats.length)} ${ids}`,
    );
  }
  return `${clauses.join('; ')} (not skipped)`;
}

/** What a new row may repeat: it is added all the same, and flagged. */
function possibleDuplicatesOf(draft: Draft, report: AddedRowReport, book: RowsBook): PossibleDuplicate[] {
  const hand = handEnteredMatches(draft, book);
  const repeats = repeatMatches(draft, book).filter((t) => !hand.includes(t));
  if (!hand.length && !repeats.length) return [];
  return [
    {
      row: report.row,
      key: report.key,
      date: draft.date,
      payee: report.payee,
      amount: draft.amount,
      reason: duplicateReason(draft, hand, repeats),
      matches: [...hand, ...repeats].map((t) => ({
        id: t.id,
        date: t.date,
        payee: t.payee,
        amount: t.amount,
        category: t.category,
      })),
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
        (m) => `  possible duplicate row ${d.row}: ${m.date} ${m.payee} ${f(m.amount)} [${m.id}] — ${d.reason}`,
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

  const writing = await beginWrite(ctx, view, sidecar);
  const { backup } = writing;
  // Together: rows added before one that fails would stay, with no undo batch.
  const ids = await allOrNone(ctx, 'The transactions were not saved', () => planned.map((p) => addPlanned(ctx, p)));
  const added = planned.map((p, i): AddedRowReport => ({ ...p.report, id: ids[i], status: 'added' }));
  const actions = planned.map(
    ({ report: r }, i): UndoAction => ({
      kind: 'change',
      change: { remove: ids[i] },
      description: `Remove added transaction ${ids[i]} (${r.date} ${r.payee || '(no payee)'} ${format(r.amount)})`,
    }),
  );
  const summary = [
    ...addedSummary(added, skipped, possibleDuplicates, format),
    `Backup: ${backup.file} in ${backup.folder}`,
  ];
  const batch = makeBatch(ctx, 'add-transactions', summary[0], actions);
  const at = ctx.now?.() ?? new Date().toISOString();
  planned.forEach((p, i) => {
    sidecar.imports[p.key] = { batch: batch.id, at, transactionId: ids[i] };
  });
  await finishWrite(ctx, writing, batch);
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

export interface EditTransactionInput {
  id: string;
  fields: EditFields;
  dryRun?: boolean;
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

const changeLines = (changes: readonly FieldChange[]) =>
  changes.map((c) => `  ${c.field}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);

/** What an edit that changes nothing says, before it or after. */
const unchanged = (id: string, dryRun: boolean, summary: string): EditTransactionResult => ({
  summary,
  dryRun,
  id,
  changed: false,
  changes: [],
});

const isOffBudget = (accounts: Account[], id: string) => accounts.find((a) => a.id === id)?.onBudget === false;

export async function editTransaction(ctx: AgentContext, input: EditTransactionInput): Promise<EditTransactionResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const { id } = input;
  const old = ledger.transaction(id);
  const before = ledger.draft(id);
  if (!old || !before) throw new Error(`Transaction not found: ${id}`);
  const accounts = accountList(view);
  const categories = [...view.categories, ...view.hiddenCategories];
  const fields = input.fields ?? {};
  if (!Object.keys(fields).length)
    throw new Error(
      'No fields to change (use --date, --payee, --category, --memo, --amount, --cleared, --account, --transfer-to or --splits).',
    );
  if (fields.category !== undefined && old.transferAccountId && isOffBudget(accounts, old.accountId))
    throw new Error(`Transaction ${id} is off budget: ${OFF_BUDGET_SIDE}.`);
  const after = editedDraft(before, fields, view, ledger, editLists(view, categories, accounts));
  const changes = draftChanges(before, after);
  if (!changes.length) return unchanged(id, Boolean(input.dryRun), `Nothing changed on transaction ${id}.`);
  // Before the dry run's answer, which is what the edit itself would say.
  refuseReconciled(old, before, after, view);
  if (input.dryRun) {
    const summary = [
      `Dry run: would change transaction ${id} (${describeRow(rowLike(after, categories, accounts), view.currency)}):`,
      ...changeLines(changes),
      'Nothing written.',
    ];
    return { summary: summary.join('\n'), dryRun: true, id, changed: true, changes };
  }
  return writeEdit(ctx, view, id, { before, after, changes });
}

/**
 * A reconciled row's amount, date, account and cleared state are what its account was reconciled with. The screens ask
 * before changing them (asksReconciled); an agent has no one to ask mid-command, so it leaves them to the person.
 */
function refuseReconciled(old: LedgerTransaction, before: Draft, after: Draft, view: BudgetView): void {
  if (!old.reconciled) return;
  const { amount, date, accountId } = before;
  if (asksReconciled({ reconciled: true, amount, date, accountId }, after, view.currency) || !after.cleared)
    throw new Error(
      `Transaction ${old.id} is reconciled: its amount, date, account and cleared state stay as reconciled. Change them in Dollar Duty or YNAB4, which ask first; payee, category and memo can be edited here.`,
    );
}

/** Saves the edit with its backup and undo record, and says what it did. */
async function writeEdit(
  ctx: AgentContext,
  view: BudgetView,
  id: string,
  { before, after, changes }: { before: Draft; after: Draft; changes: FieldChange[] },
): Promise<EditTransactionResult> {
  const writing = await beginWrite(ctx, view);
  const { backup } = writing;
  // The budget is looked at once it has the edit: one refused then is taken back.
  const row = await allOrNone(ctx, `Transaction ${id} was not saved`, () => changeTransaction(ctx, id, before, after));
  if (!row) return unchanged(id, false, `The budget did not change transaction ${id}.`);
  const summary = [
    `Edited transaction ${id}:`,
    ...changeLines(changes),
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'edit', `Edited transaction ${id}`, [restoring(id, before, after, view)]);
  await finishWrite(ctx, writing, batch);
  return {
    summary,
    dryRun: false,
    id,
    changed: true,
    changes,
    transaction: {
      id: row.id,
      date: row.date,
      amount: row.amount,
      payee: row.payee,
      category: row.category,
      cleared: row.cleared,
      reconciled: row.reconciled,
    },
    ...writeReport(false, backup, batch.id),
  };
}

/** The Change that makes transaction `id`, now as `from`, what `to` says. */
const changeTo = (id: string, from: Draft, to: Draft) =>
  saveTransaction(to, { id, accountId: from.accountId, transferAccountId: from.transferAccountId });

/** Makes the edit in the budget; returns the row it left, or null when the budget had nothing to change. */
function changeTransaction(ctx: AgentContext, id: string, before: Draft, after: Draft): LedgerTransaction | null {
  const lastEntry = () => ctx.budget.view().history[0]?.id;
  const entryBefore = lastEntry();
  if (!ctx.budget.change(changeTo(id, before, after)).saved) throw new Error(`Transaction ${id} was not saved.`);
  const row = ctx.budget.ledger().transaction(id);
  if (!row) throw new Error(`Transaction ${id} is no longer in the budget.`);
  if (lastEntry() === entryBefore) return null;
  if (row.amount !== after.amount) throw new Error(`The budget did not keep the edited amount on ${id}.`);
  return row;
}

/** What undoes the edit. */
function restoring(id: string, before: Draft, after: Draft, view: BudgetView): UndoAction {
  const { date, payee, amount, memo } = before;
  const was = { date, payee: payee?.name ?? '', amount, category: '', memo, transferAccountName: null };
  return {
    kind: 'change',
    change: changeTo(id, after, before),
    description: `Restore transaction ${id} to ${describeRow(was, view.currency)}`,
  };
}

/** Why the off-budget side of a transfer in or out of the budget is not categorized. */
const OFF_BUDGET_SIDE = 'its category goes on the transfer’s other side, in the budget account';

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
    else if (account && !account.onBudget)
      skipped.push({
        id,
        reason: row.transferAccountId ? OFF_BUDGET_SIDE : 'off-budget accounts have no category',
      });
    else if (row.transferAccountId && !needsCategory(row.accountId, row.transferAccountId, { accounts }))
      skipped.push({ id, reason: 'transfers between budget accounts take no category' });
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
  const writing = await beginWrite(ctx, view);
  const { backup } = writing;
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
  await finishWrite(ctx, writing, batch);
  return {
    summary,
    dryRun: false,
    category: { id: targetId, name: targetName },
    changed,
    skipped,
    ...writeReport(false, backup, batch.id),
  };
}
