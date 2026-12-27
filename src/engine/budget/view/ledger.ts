// The budget as plain records: every transaction, payee, group and schedule, however old, with names in place of ids'
// lookups and amounts in currency units. The view holds what a screen shows; this holds the rest. Nothing here gives away
// how YNAB 4 keeps a budget, so what is built on it (engine/agent) needs to know nothing of that format.
import { type Currency, roundAmount } from '../../core/currency';
import type { Entity } from '../../core/entity';
import { addMonths, type Rules } from '../../core/math';
import { type Recurrence, recurrenceOf } from '../../core/schedule';
import {
  categoryBudgetId,
  DEFERRED_INCOME,
  HIDDEN_MASTER,
  IMMEDIATE_INCOME,
  isCleared,
  isTransferPayee,
  SPLIT,
} from '../../core/schema';
import { type Draft, MONEY_WORDS } from '../model';

export interface LedgerAccount {
  id: string;
  name: string;
  /** Closed: kept with its transactions, out of the lists. */
  hidden: boolean;
  /** The statement it was last reconciled to; its date is null when it never was. */
  lastReconciled: { date: string | null; balance: number };
}

export interface LedgerGroup {
  id: string;
  name: string;
}

export interface LedgerCategory {
  id: string;
  name: string;
  /** The group it is in; for a hidden category, the one that holds the hidden ones. */
  groupId: string;
  hidden: boolean;
}

export interface LedgerPayee {
  id: string;
  name: string;
  /** It stands for an account, as the payee of transfers to it. */
  transfer: boolean;
}

export interface LedgerLine {
  id: string;
  categoryId: string | null;
  /** Its category as a register labels it: its name, "Income for October" or "Transfer". */
  category: string;
  amount: number;
  memo: string;
  transfer: boolean;
  transferAccountId: string | null;
  transferAccountName: string | null;
}

export interface LedgerTransaction extends LedgerLine {
  accountId: string;
  accountName: string;
  /** yyyy-mm-dd */
  date: string;
  payeeId: string | null;
  payee: string;
  checkNumber: string | null;
  /** Cleared, or cleared and reconciled. */
  cleared: boolean;
  reconciled: boolean;
  flag: string | null;
  split: boolean;
  /** A split's lines, in its order; empty when it is not one. */
  lines: LedgerLine[];
  /** Typed by a person or entered by the scheduler, not read from a bank's file. */
  enteredByHand: boolean;
}

export interface LedgerSchedule {
  id: string;
  /** The payee, or "Transfer : Savings" for a transfer. */
  payee: string;
  /** Null for none, and for a split. */
  categoryId: string | null;
  amount: number;
  recurrence: Recurrence;
}

/** One record as it stands, for telling whether it changed: compare `revision` within a session and `held` across them. */
export interface RecordState {
  /** The last change made to it, "<device letter>-<count>"; a change not synced yet has a letter no device has. */
  revision: string;
  /** What it holds, fit to keep as JSON and compare with what it holds later. */
  held(): Record<string, unknown>;
}

/**
 * The budget at one moment, with this device's waiting changes applied. A later change doesn't show in it: read another.
 * Each list is worked out when first asked for. Deleted records are in none.
 */
export interface Ledger {
  readonly accounts: readonly LedgerAccount[];
  /** Every group, the budget's own ones too. */
  readonly groups: readonly LedgerGroup[];
  readonly categories: readonly LedgerCategory[];
  readonly payees: readonly LedgerPayee[];
  /** Newest first, then by id. */
  readonly transactions: readonly LedgerTransaction[];
  readonly schedules: readonly LedgerSchedule[];
  account(id: string): LedgerAccount | undefined;
  group(id: string): LedgerGroup | undefined;
  category(id: string): LedgerCategory | undefined;
  payee(id: string): LedgerPayee | undefined;
  transaction(id: string): LedgerTransaction | undefined;
  /** A transaction as the entry form takes it, to edit and save with a Change. */
  draft(transactionId: string): Draft | undefined;
  /** The money assigned to a category in a month (yyyy-mm). */
  budgeted(month: string, categoryId: string): number;
  /** Whether a transaction, a split line or money assigned in any month uses the category. */
  categoryInUse(categoryId: string): boolean;
  /** Every record by id, deleted ones too: what a write changed is what differs between two of these. */
  records(): ReadonlyMap<string, RecordState>;
}

/** What naming and rounding need of the budget's view. */
export interface LedgerLook {
  currency: Pick<Currency, 'digits'>;
  rules: Rules;
  /** The categories a person sees, under the names they see. */
  categories: readonly { id: string; name: string }[];
  hiddenCategories: readonly { id: string; name: string }[];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const monthName = (date: string): string => MONTHS[Number(date.slice(5, 7)) - 1] ?? '';

const textOf = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const idOf = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

// Kept for the sync, and says nothing about what the record holds.
const BOOKKEEPING = new Set(['entityVersion', 'madeWithKnowledge', 'isResolvedConflict']);

/** The record's own fields, sorted. One that is absent, null or false counts as absent: a sync may write or drop those. */
function heldBy(e: Entity): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(e)
      .filter(([k, v]) => !BOOKKEEPING.has(k) && v !== null && v !== undefined && v !== false)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

const linesOf = (e: Entity): Entity[] =>
  e.categoryId === SPLIT ? ((e.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone) : [];

export function ledgerOf(entities: ReadonlyMap<string, Entity>, look: LedgerLook): Ledger {
  const { digits } = look.currency;
  const amountOf = (e: Entity): number => roundAmount(Number(e.amount ?? 0), digits);
  const live = (type: string): Entity[] =>
    [...entities.values()].filter((e) => e.entityType === type && !e.isTombstone);
  const one = (type: string, id: string): Entity | undefined => {
    const e = entities.get(id);
    return e?.entityType === type && !e.isTombstone ? e : undefined;
  };

  const toAccount = (e: Entity): LedgerAccount => ({
    id: e.entityId,
    name: String(e.accountName ?? ''),
    hidden: Boolean(e.hidden),
    lastReconciled: { date: idOf(e.lastReconciledDate), balance: Number(e.lastReconciledBalance ?? 0) },
  });
  const toGroup = (e: Entity): LedgerGroup => ({ id: e.entityId, name: String(e.name ?? '') });
  const toCategory = (e: Entity): LedgerCategory => ({
    id: e.entityId,
    name: shownNames().get(e.entityId) ?? String(e.name ?? ''),
    groupId: String(e.masterCategoryId ?? ''),
    hidden: e.masterCategoryId === HIDDEN_MASTER,
  });
  const toPayee = (e: Entity): LedgerPayee => ({
    id: e.entityId,
    name: String(e.name ?? ''),
    transfer: isTransferPayee(e.entityId),
  });

  const shownNames = once(() => new Map([...look.categories, ...look.hiddenCategories].map((c) => [c.id, c.name])));
  const accounts = once(() => live('account').map(toAccount));
  const groups = once(() => live('masterCategory').map(toGroup));
  const categories = once(() => live('category').map(toCategory));
  const payees = once(() => live('payee').map(toPayee));

  const accountName = (id: string | null): string | null =>
    id === null ? null : ((one('account', id)?.accountName as string | undefined) ?? null);
  const payeeName = (id: string | null): string => (id === null ? '' : String(one('payee', id)?.name ?? ''));

  function categoryLabel(id: string | null, date: string, transfer: boolean, lines: number): string {
    if (id === SPLIT) return `Split (${lines})`;
    if (!id) return transfer ? 'Transfer' : '';
    if (id === IMMEDIATE_INCOME)
      return look.rules === 'nynab' ? MONEY_WORDS.nynab.income : `Income for ${monthName(date)}`;
    if (id === DEFERRED_INCOME) return `Income for ${monthName(addMonths(date.slice(0, 7), 1))}`;
    return shownNames().get(id) ?? String(one('category', id)?.name ?? '');
  }

  /** What a transaction and a split's line have in common. */
  function toLine(e: Entity, date: string, transfer: boolean, lines: number): LedgerLine {
    const transferAccountId = transfer ? idOf(e.targetAccountId) : null;
    const categoryId = idOf(e.categoryId);
    return {
      id: e.entityId,
      categoryId,
      category: categoryLabel(categoryId, date, transfer, lines),
      amount: amountOf(e),
      memo: textOf(e.memo),
      transfer,
      transferAccountId,
      transferAccountName: accountName(transferAccountId),
    };
  }

  function toTransaction(e: Entity): LedgerTransaction {
    const date = String(e.date);
    const accountId = String(e.accountId ?? '');
    const payeeId = idOf(e.payeeId);
    const lines = linesOf(e).map((s) =>
      toLine(s, date, Boolean(s.transferTransactionId || s.targetAccountId) || isTransferPayee(s.payeeId), 0),
    );
    return {
      ...toLine(e, date, Boolean(e.transferTransactionId) || isTransferPayee(e.payeeId), lines.length),
      accountId,
      accountName: accountName(accountId) ?? '',
      date,
      payeeId,
      payee: payeeName(payeeId),
      checkNumber: textOf(e.checkNumber) || null,
      cleared: isCleared(e.cleared),
      reconciled: e.cleared === 'Reconciled',
      flag: typeof e.flag === 'string' ? e.flag : null,
      split: e.categoryId === SPLIT,
      lines,
      enteredByHand: e.source !== 'Imported' && e.source !== 'ImportedIphone',
    };
  }

  const transactions = once(() =>
    live('transaction')
      .filter((e) => typeof e.date === 'string')
      .map(toTransaction)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  );

  const schedules = once(() =>
    live('scheduledTransaction').flatMap((e): LedgerSchedule[] => {
      const recurrence = recurrenceOf(e);
      if (!recurrence) return [];
      const to = isTransferPayee(e.payeeId) ? idOf(e.targetAccountId) : null;
      return [
        {
          id: e.entityId,
          payee: to ? `Transfer : ${accountName(to) ?? ''}` : payeeName(idOf(e.payeeId)),
          categoryId: e.categoryId === SPLIT ? null : idOf(e.categoryId),
          amount: amountOf(e),
          recurrence,
        },
      ];
    }),
  );

  function toDraft(e: Entity): Draft {
    const transferAccountId = e.transferTransactionId ? idOf(e.targetAccountId) : null;
    const payeeId = idOf(e.payeeId);
    const checkNumber = textOf(e.checkNumber);
    return {
      accountId: String(e.accountId),
      transferAccountId,
      date: String(e.date),
      amount: amountOf(e),
      payee: transferAccountId || !payeeId ? null : { id: payeeId, name: payeeName(payeeId) },
      categoryId: idOf(e.categoryId),
      memo: textOf(e.memo),
      ...(checkNumber && { checkNumber }),
      cleared: isCleared(e.cleared),
      flag: typeof e.flag === 'string' ? e.flag : null,
      ...(e.categoryId === SPLIT && {
        lines: linesOf(e).map((s) => ({
          id: s.entityId,
          categoryId: idOf(s.categoryId),
          amount: amountOf(s),
          memo: textOf(s.memo),
          ...(s.targetAccountId ? { transferAccountId: String(s.targetAccountId) } : {}),
        })),
      }),
    };
  }

  const found =
    <T>(type: string, to: (e: Entity) => T) =>
    (id: string): T | undefined => {
      const e = one(type, id);
      return e && to(e);
    };

  return {
    get accounts() {
      return accounts();
    },
    get groups() {
      return groups();
    },
    get categories() {
      return categories();
    },
    get payees() {
      return payees();
    },
    get transactions() {
      return transactions();
    },
    get schedules() {
      return schedules();
    },
    account: found('account', toAccount),
    group: found('masterCategory', toGroup),
    category: found('category', toCategory),
    payee: found('payee', toPayee),
    transaction: found('transaction', toTransaction),
    draft: found('transaction', toDraft),
    budgeted: (month, categoryId) => Number(entities.get(categoryBudgetId(month, categoryId))?.budgeted ?? 0),
    categoryInUse: (id) =>
      live('transaction').some(
        (e) =>
          e.categoryId === id ||
          ((e.subTransactions as Entity[] | undefined) ?? []).some((s) => !s.isTombstone && s.categoryId === id),
      ) || live('monthlyCategoryBudget').some((e) => e.categoryId === id && Number(e.budgeted ?? 0) !== 0),
    records: once(
      () =>
        new Map(
          [...entities].map(([id, e]) => [id, { revision: String(e.entityVersion ?? ''), held: () => heldBy(e) }]),
        ),
    ),
  };
}

function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}
