// What the screens show: the synced budget with this phone's waiting changes applied by the same code that
// uploads them (src/engine/budget/changes/log.ts), read the way desktop reads it. Nothing here lays a change over a
// number: every number is worked out from the budget the next sync will leave, so what the phone shows
// before it syncs is what desktop shows after.
import { currencyOf, roundAmount, withLook } from '../../core/currency';
import { liveFlagNames } from '../../core/flag-names';
import {
  type ActivityPart,
  addMonths,
  type BudgetNumbers,
  computeBudget,
  hasRealData,
  type Rules,
} from '../../core/math';
import { chosenLook } from '../../core/number-look';
import { recurrenceOf, upcoming } from '../../core/schedule';
import {
  DEFERRED_INCOME,
  HIDDEN_MASTER,
  IMMEDIATE_INCOME,
  isBuiltInMaster,
  isCardType,
  isCleared,
  isIncome,
  isTransferPayee,
  monthOfCategoryBudget,
  PRE_YNAB_DEBT_MASTER,
  preYnabDebtCategoryId,
  SPLIT,
  UNCATEGORIZED,
} from '../../core/schema';
import { type Target, type TargetProgress, targetProgress } from '../../core/targets';
import type { Entity, Entries } from '../../sync';
import { cardsOwe } from '../plan';
import { ageOfMoneyByMonth } from './age-of-money';
import { daysOfBuffering } from './days-of-buffering';
import {
  type Account,
  type Act,
  type BudgetData,
  type Category,
  type CategoryGroup,
  type CategoryMonth,
  type Draft,
  MONEY_WORDS,
  type Month,
  type Payee,
  type PayeeRuleRow,
  type RuleOperator,
  type Scheduled,
  type Transaction,
} from '../model';
import {
  accountInUse,
  creations,
  emptyLog,
  fold,
  isMatched,
  type Log,
  scheduledCardPayments,
  scheduledNet,
  scheduledOutflows,
} from '../changes';
import { guessPayee } from './payee-prefill';
import { type LinePayees, linePayeesOf } from './line-payees';
import { categoryDisplayName, type KeptForSearch, parseSearch, runSearch, searchables, searchContext } from './search';

/** Each month with its Age of Money (age-of-money.ts), worked out in one walk through the transactions. */
function withAgeOfMoney<T extends { months: Month[] }>(read: T, all: Entity[]): T {
  const ages = ageOfMoneyByMonth(
    all,
    read.months.map((m) => m.month),
  );
  for (const m of read.months) m.ageOfMoney = ages.get(m.month) ?? null;
  return read;
}

/** Months ahead of this one the Budget screen offers, as YNAB lets you budget ahead. */
const FUTURE_MONTHS = 12;
/** Months kept, counted back from the last one. */
const KEEP_MONTHS = 48 + FUTURE_MONTHS;
/** Transactions each register shows. */
const REGISTER_LENGTH = 60;
/** Rows of the all-accounts register Activity starts with, before rounding up to the end of the day. */
const ACTIVITY_PAGE = 40;

/** How many things wait to upload in `log`. Each thing waits once, however often it changed: a budgeted amount, a note, a transaction. */
export function waitingIn(log: Log): number {
  // biome-ignore lint/style/noNonNullAssertion: every step belongs to an act of the same log
  const acts = log.steps.map((s) => log.acts.find((a) => a.id === s.act)!);
  return new Set(
    acts.flatMap((a) =>
      a.facts.map((f) => `${f.key} ${f.field === 'budgeted' || f.field === 'note' ? f.field : 'tx'}`),
    ),
  ).size;
}

/** How many of the waiting changes a sync set aside (`told`): the rest only wait for the next sync. */
export function notSentIn(log: Log, told: readonly string[]): number {
  if (!told.length) return 0;
  return waitingIn({ ...log, steps: log.steps.filter((s) => told.includes(s.act)) });
}

/** Transactions uploaded lately, as Activity lists them. */
const SENT = 30;

/**
 * Desktop's mangled hidden-category name "OldMaster`SubName`OldMasterId" back to the name it shows,
 * "OldMaster: SubName". Backticks are forbidden in category and master names,
 * so the separator is safe to split on.
 */
function unmangleHiddenName(name: string): string {
  const parts = name.split('`');
  return parts.length >= 2 ? `${parts[0].trim()}: ${parts[1].trim()}` : name;
}

/** The registers last read, and what from: the screens read the same budget several times for each change. */
let lastRead: {
  synced: ReadonlyMap<string, Entity>;
  size: number;
  log: string;
  rules: Rules;
  read: ReturnType<typeof foldRegisters>;
} | null = null;

/**
 * The budget's registers: `synced` with `log` folded in, each account's transactions as rows, newest first, every
 * one of them, and the all-accounts register they make. readBudget shows the start of each; olderRows pages through the
 * rest. Read again only when `synced` (kept whole: a sync keeps a new map) or `log` is another; the rows are shared
 * between the calls, so nothing may change them.
 */
function readRegisters(synced: ReadonlyMap<string, Entity>, log: Log, rules?: Rules): ReturnType<typeof foldRegisters> {
  const text = JSON.stringify(log);
  // `rules` names the rows' income category; a reader that shows no row names (rules undefined) takes either reading.
  if (
    lastRead?.synced !== synced ||
    lastRead.size !== synced.size ||
    lastRead.log !== text ||
    (rules !== undefined && lastRead.rules !== rules)
  )
    lastRead = {
      synced,
      size: synced.size,
      log: text,
      rules: rules ?? 'ynab4',
      read: foldRegisters(synced, log, rules ?? 'ynab4'),
    };
  return lastRead.read;
}

function foldRegisters(synced: ReadonlyMap<string, Entity>, log: Log, rules: Rules) {
  const replica = fold(synced, log);
  const all = [...replica.entities.values()];
  const live = all.filter((e) => !e.isTombstone);
  const byId = new Map(live.map((e) => [e.entityId, e]));
  // The live entities of each type, in the budget's order: the screens read a few hundred of them out of the many rows.
  const kinds = new Map<unknown, Entity[]>();
  for (const e of live) {
    const list = kinds.get(e.entityType);
    if (list) list.push(e);
    else kinds.set(e.entityType, [e]);
  }
  const ofType = (type: string): Entity[] => kinds.get(type) ?? [];
  const meta = ofType('budgetMetaData')[0];
  const currency = currencyOf(
    String(meta?.currencyLocale ?? 'en_US'),
    (meta?.currencyISOSymbol as string | null | undefined) ?? null,
    String(meta?.dateLocale ?? 'en_US'),
  );
  // What the waiting steps wrote: transactions they created wait to upload, the others carry a change.
  const stateOf = (id: string): Transaction['state'] => {
    if (!replica.changed.has(id)) return 'synced';
    const before = synced.get(id);
    return before && !before.isTombstone ? 'edited' : 'waiting';
  };
  // biome-ignore lint/style/noNonNullAssertion: every step belongs to an act of the same log
  const waiting = log.steps.map((s) => log.acts.find((a) => a.id === s.act)!);

  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const openAccounts = ofType('account')
    .filter((e) => !e.hidden)
    .sort(byIndex);
  const hiddenAccountEntities = ofType('account')
    .filter((e) => e.hidden)
    .sort(byIndex);
  const round = (n: number) => roundAmount(n, currency.digits);

  const categoryName = (id: unknown, date: string): string => {
    if (!id) return '';
    // New YNAB's register says where income goes, Ready to Assign; YNAB 4's, which month it is for.
    if (id === IMMEDIATE_INCOME && rules === 'nynab') return MONEY_WORDS.nynab.income;
    if (isIncome(id)) {
      const [y, m] = date.split('-').map(Number);
      return `Income for ${monthName(new Date(y, m - 1 + (id === DEFERRED_INCOME ? 1 : 0), 1).getMonth())}`;
    }
    return String(byId.get(String(id))?.name ?? '');
  };
  const accountName = (id: string) => String(byId.get(id)?.accountName ?? '');
  const enteredTwice = (t: Entity) => {
    const m = t.dateEnteredFromSchedule != null && /^(.+)_(\d{4}-\d{2}-\d{2})_(\d+)$/.exec(t.entityId);
    if (!m || m[3] === '0') return false;
    return byId.has(`${m[1]}_${m[2]}_0`);
  };
  const reviewOf = (t: Entity): Transaction['review'] => {
    if (isMatched(t)) return 'matched';
    if (t.accepted !== false) return undefined;
    if (t.dateEnteredFromSchedule != null) return 'scheduled';
    return t.source != null && t.source !== 'UserEntered' ? 'imported' : undefined;
  };
  const build = (t: Entity): Transaction => {
    const split = t.categoryId === SPLIT;
    const parts = split ? ((t.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone) : [];
    const transfer = Boolean(t.transferTransactionId) || isTransferPayee(t.payeeId);
    return {
      id: t.entityId,
      accountId: String(t.accountId),
      accountName: accountName(String(t.accountId)),
      date: String(t.date),
      amount: round(Number(t.amount ?? 0)),
      payee: String(byId.get(String(t.payeeId))?.name ?? ''),
      payeeId: (t.payeeId as string | null | undefined) ?? null,
      category: split
        ? `Split (${parts.length})`
        : categoryName(t.categoryId, String(t.date)) || (transfer ? 'Transfer' : ''),
      categoryId: (t.categoryId as string | null | undefined) ?? null,
      transferAccountId: transfer ? ((t.targetAccountId as string | null | undefined) ?? null) : null,
      memo: (t.memo as string | null | undefined) ?? null,
      ...(typeof t.checkNumber === 'string' && t.checkNumber.trim() && { checkNumber: t.checkNumber.trim() }),
      cleared: isCleared(t.cleared),
      reconciled: t.cleared === 'Reconciled',
      flag: (t.flag as string | null | undefined) ?? null,
      ...(reviewOf(t) && { review: reviewOf(t) }),
      split,
      ...(split && {
        lines: parts.map((p) => ({
          id: p.entityId,
          categoryId: (p.categoryId as string | null | undefined) ?? null,
          amount: round(Number(p.amount ?? 0)),
          memo: typeof p.memo === 'string' ? p.memo.trim() : '',
          transfer: Boolean(p.targetAccountId || p.transferTransactionId) || isTransferPayee(p.payeeId),
          transferAccountId: (p.targetAccountId as string | null | undefined) || null,
        })),
      }),
      ...(transfer && t.transferTransactionId && byId.get(String(t.transferTransactionId))?.entityType !== 'transaction'
        ? { splitLine: true as const }
        : {}),
      state: stateOf(t.entityId),
      ...(enteredTwice(t) && { twice: true as const }),
    };
  };

  // A row is made again only when its entity, or a name, the currency or the rules (which name income) it shows, changed since the last read.
  const context = `${rules}\u0001${currency.digits}\u0001${['account', 'payee', 'category'].flatMap((type) => ofType(type).map((e) => `${e.entityId}\u0000${e.name ?? e.accountName ?? ''}`)).join('\u0001')}`;
  if (made.context !== context) made = { context, rows: new WeakMap() };
  const rows = made.rows;
  const row = (t: Entity): Transaction => {
    // The fold copies every entity, so a row is kept by the synced entity, which stays the same object from read to read.
    // One a waiting step touched is a new copy each time, never kept.
    const source = (!replica.changed.has(t.entityId) && synced.get(t.entityId)) || t;
    const kept = rows.get(source);
    if (kept && (t.dateEnteredFromSchedule == null || Boolean(kept.twice) === enteredTwice(t))) return kept;
    const fresh = build(t);
    rows.set(source, fresh);
    return fresh;
  };

  // Each account's transactions, newest first, in desktop's all-accounts order; closed accounts' too, as desktop's All
  // Accounts holds them.
  const accounts = [...openAccounts, ...hiddenAccountEntities];
  const ids = new Set(accounts.map((a) => a.entityId));
  const every = ordered(
    ofType('transaction').flatMap((t) => (typeof t.date === 'string' && ids.has(String(t.accountId)) ? [row(t)] : [])),
  );
  const registers = new Map(accounts.map((a) => [a.entityId, [] as Transaction[]]));
  // biome-ignore lint/style/noNonNullAssertion: every row is of one of these accounts
  for (const t of every) registers.get(t.accountId)!.push(t);
  // Desktop's all-accounts register, without what this phone added and has not uploaded: Activity lists those apart.
  const allAccounts = every.filter(notWaiting);
  const firstPage = wholeDays(allAccounts, 0, ACTIVITY_PAGE);
  return {
    replica,
    all,
    live,
    byId,
    ofType,
    currency,
    waiting,
    openAccounts,
    hiddenAccountEntities,
    byIndex,
    round,
    row,
    registers,
    allAccounts,
    firstPage,
  };
}

/** The rows made so far, by the entity they were made from, while the names and currency they show stay `context`. */
let made: { context: string; rows: WeakMap<Entity, Transaction> } = { context: '', rows: new WeakMap() };
/** The rows of the last read, in order: the next read keeps that order for the rows it shares and sorts only the others. */
let lastOrder: Transaction[] = [];

/**
 * `rows` in activityOrder. The rows of the last read that are still here are in order already, so only the rows made
 * since are sorted, and the two merged: a change is a few rows, not the whole register.
 */
function ordered(rows: Transaction[]): Transaction[] {
  const fresh = new Set(rows);
  const kept = lastOrder.filter((t) => fresh.delete(t));
  const added = [...fresh].sort(activityOrder);
  const out: Transaction[] = [];
  let i = 0;
  let j = 0;
  while (i < kept.length && j < added.length) out.push(activityOrder(kept[i], added[j]) <= 0 ? kept[i++] : added[j++]);
  while (i < kept.length) out.push(kept[i++]);
  while (j < added.length) out.push(added[j++]);
  lastOrder = out;
  return out;
}

const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleString('en-US', { month: 'long' }),
);
/** A month's name in English, January for 0: desktop names income months so. */
const monthName = (month: number) => MONTH_NAMES[month];

/** Where a page of `rows` from `start` ends: `count` rows on, and on to the end of the day the last of them is in. */
function wholeDays(rows: Transaction[], start: number, count: number): number {
  let end = Math.min(rows.length, start + count);
  while (end > start && end < rows.length && rows[end].date === rows[end - 1].date) end++;
  return end;
}

/**
 * What the screens show for a budget whose synced entities are `synced`, with this phone's waiting changes
 * applied (none by default: then it is what desktop shows for the folder). A change that can't be written shows
 * as waiting and changes nothing else.
 */
export function readBudget(
  synced: ReadonlyMap<string, Entity>,
  log: Log = emptyLog(),
  prefs: { defaultAccountId?: string | null; lastAccountId?: string | null } = {},
  /** The month the phone is in, "yyyy-mm": the months shown run on from it. The caller takes it from the clock it was given. */
  month: string,
  rules: Rules = 'ynab4',
  /** The categories' targets, by category id (sync/entries-file.ts); none when the budget has none. */
  targets: Record<string, Target> = {},
  /** The day on the phone's clock, "yyyy-mm-dd", when Days of Buffering is wanted; absent for a rules preview. */
  today?: string,
): BudgetData {
  const {
    replica,
    all,
    live,
    byId,
    ofType,
    currency,
    waiting,
    openAccounts,
    hiddenAccountEntities,
    row,
    registers,
    allAccounts,
    firstPage,
  } = readRegisters(synced, log, rules);
  // Balances are computeBudget's integer sums, each amount rounded to the currency first as desktop does,
  // so the Accounts tab and the budget agree to the last decimal.
  let through = month;
  for (let i = 0; i < FUTURE_MONTHS; i++) through = addMonths(through, 1);
  const numbers = computeBudget(all, currency.digits, through, rules);
  const unit = (n: number) => n / 10 ** currency.digits || 0;
  const totals = { onBudget: 0, offBudget: 0, hidden: 0 };
  const accounts: Account[] = [];
  const payers = new Set(openAccounts.filter((a) => !isCardType(a.accountType)).map((a) => a.entityId));
  for (const a of openAccounts) {
    // biome-ignore lint/style/noNonNullAssertion: registers has an entry for every open account
    const rows = registers.get(a.entityId)!;
    const { cleared, uncleared, working, reconciled } = numbers.accounts.get(a.entityId) ?? {
      cleared: 0,
      uncleared: 0,
      working: 0,
      reconciled: 0,
    };
    const onBudget = a.onBudget !== false;
    totals[onBudget ? 'onBudget' : 'offBudget'] += working;
    const { shown, older } = splitRegister(rows);
    // A balance moved from another card is no payment from an account the person pays with.
    const paidFrom = isCardType(a.accountType)
      ? rows.find((t) => t.amount > 0 && payers.has(t.transferAccountId ?? ''))?.transferAccountId
      : null;
    accounts.push({
      id: a.entityId,
      name: String(a.accountName ?? ''),
      onBudget,
      type: String(a.accountType ?? ''),
      note: String(a.note ?? ''),
      hidden: false,
      deletable: !accountInUse(live, a.entityId),
      cleared: unit(cleared),
      uncleared: unit(uncleared),
      balance: unit(working),
      ...reconciling(a, unit(reconciled), rows),
      ...(paidFrom && { paidFrom }),
      transactions: shown,
      more: older.length > 0,
    });
  }

  // Hidden accounts keep a separate total, as desktop's sidebar does; their
  // balances come from the same integer sums as every other account.
  const hiddenAccounts: Account[] = hiddenAccountEntities.map((a) => {
    const { cleared, uncleared, working, reconciled } = numbers.accounts.get(a.entityId) ?? {
      cleared: 0,
      uncleared: 0,
      working: 0,
      reconciled: 0,
    };
    totals.hidden += working;
    // biome-ignore lint/style/noNonNullAssertion: registers holds every account
    const rows = registers.get(a.entityId)!;
    const { shown, older } = splitRegister(rows);
    return {
      id: a.entityId,
      name: String(a.accountName ?? ''),
      onBudget: a.onBudget !== false,
      type: String(a.accountType ?? ''),
      note: String(a.note ?? ''),
      hidden: true,
      deletable: !accountInUse(live, a.entityId),
      cleared: unit(cleared),
      uncleared: unit(uncleared),
      balance: unit(working),
      ...reconciling(a, unit(reconciled), rows),
      transactions: shown,
      more: older.length > 0,
    };
  });

  const { categories, hiddenCategories, groups } = categoryListsOf(ofType, rules);

  const rulesOf = new Map<string, PayeeRuleRow[]>();
  const usedPayees = new Set<unknown>();
  for (const e of ofType('payeeStringCondition')) {
    const rules = rulesOf.get(String(e.parentPayeeId)) ?? [];
    rules.push({ id: e.entityId, operator: e.operator as RuleOperator, operand: String(e.operand ?? '') });
    rulesOf.set(String(e.parentPayeeId), rules);
  }
  for (const e of ofType('transaction')) usedPayees.add(e.payeeId);
  for (const e of ofType('scheduledTransaction')) usedPayees.add(e.payeeId);
  const payeesWhere = (enabled: boolean): Payee[] =>
    ofType('payee')
      .filter((e) => (e.enabled !== false) === enabled && !isTransferPayee(e.entityId))
      .map((e) => ({
        id: e.entityId,
        name: String(e.name ?? ''),
        autoFillCategoryId: (e.autoFillCategoryId as string | null | undefined) ?? null,
        autoFillMemo: String(e.autoFillMemo ?? ''),
        autoFillAmount: Number(e.autoFillAmount ?? 0) || 0,
        rules: rulesOf.get(e.entityId) ?? [],
        used: usedPayees.has(e.entityId),
      }))
      .sort((a, b) => payeeCollator.compare(a.name, b.name));
  const payees = payeesWhere(true);
  const hiddenPayees = payeesWhere(false);

  // A transaction that can't be written isn't in the budget; it still shows as waiting, from what was entered.
  const name = (id: string | null) =>
    String(replica.entities.get(id ?? '')?.name ?? replica.entities.get(id ?? '')?.accountName ?? '');
  const entered = (id: string, t: Draft): Transaction => ({
    id,
    accountId: t.accountId,
    accountName: name(t.accountId),
    date: t.date,
    amount: t.amount,
    payee: t.transferAccountId ? `Transfer : ${name(t.transferAccountId)}` : (t.payee?.name ?? ''),
    payeeId: t.payee?.id ?? null,
    category: name(t.categoryId),
    categoryId: t.categoryId,
    transferAccountId: t.transferAccountId,
    memo: t.memo || null,
    ...(t.checkNumber?.trim() && { checkNumber: t.checkNumber.trim() }),
    cleared: t.cleared,
    reconciled: false,
    flag: t.flag,
    split: false,
    state: 'waiting',
  });
  const unsent = creations(log).flatMap(({ id, tx }) => {
    const e = byId.get(id);
    return e ? [row(e)] : replica.entities.has(id) ? [] : [entered(id, tx)];
  });
  const sent = log.acts
    .flatMap((a) => {
      const e = a.sent && !waiting.includes(a) ? byId.get(a.sent.id) : undefined;
      return e ? [{ ...row(e), state: 'synced' as const }] : [];
    })
    .slice(0, SENT);

  const scheduled = ofType('scheduledTransaction')
    .flatMap((e): Scheduled[] => {
      const r = recurrenceOf(e);
      return r ? [{ ...row(e), frequency: r.frequency, next: upcoming(r, 3) }] : [];
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : collator.compare(a.payee, b.payee)));

  // A closed account's payee is not suggested for a new transaction.
  const closed = new Set(hiddenAccounts.map((a) => a.id));
  const preferred = [prefs.defaultAccountId, prefs.lastAccountId].find((id) => id && accounts.some((a) => a.id === id));
  return {
    rules,
    accounts,
    hiddenAccounts,
    accountTotals: {
      onBudget: unit(totals.onBudget),
      offBudget: unit(totals.offBudget),
      all: unit(totals.onBudget + totals.offBudget),
      hidden: unit(totals.hidden),
    },
    categories,
    hiddenCategories,
    groups,
    payees,
    hiddenPayees,
    ...withAgeOfMoney(
      readMonths(
        numbers,
        all,
        waiting,
        currency.digits,
        [...categories.filter((c) => !c.income).map((c) => c.id), UNCATEGORIZED, ...hiddenCategories.map((c) => c.id)],
        targets,
        rules === 'nynab' ? { now: month, owed: cardsOwe(accounts) } : undefined,
      ),
      all,
    ),
    targets,
    activity: allAccounts.slice(0, firstPage),
    activityMore: firstPage < allAccounts.length,
    uncleared: allAccounts.filter((t) => !t.cleared),
    review: allAccounts.filter((t) => t.review),
    scheduled,
    unsent,
    sent,
    history: log.acts
      .filter((a) => a.label)
      .map(({ id, at, label, undone, blocked }) => {
        const last = log.steps.filter((s) => s.act === id && s.dir !== 'do').pop();
        return {
          id,
          at,
          label,
          undone,
          blocked,
          ...(last && { pending: last.dir === 'undo' ? ('undo' as const) : ('redo' as const) }),
        };
      }),
    waiting: waitingIn(log),
    currency,
    newTransactionAccount: preferred ?? accounts[0]?.id ?? '',
    ...(today
      ? {
          daysOfBuffering: daysOfBuffering(all, [...accounts, ...hiddenAccounts], { today, digits: currency.digits }),
          payeeSuggestion: guessPayee([...allAccounts.filter((t) => !closed.has(t.accountId)), ...unsent], today),
        }
      : {}),
  };
}

/** A register split into the rows the view lists for its account and the older ones a page reads. */
const splitRegister = (rows: Transaction[]) => ({
  shown: rows.slice(0, REGISTER_LENGTH),
  older: rows.slice(REGISTER_LENGTH),
});
const reconciling = (a: Entity, reconciled: number, rows: Transaction[]) => ({
  reconciled,
  lastReconciled: (a.lastReconciledDate as string | null) ?? null,
  nextCheckNumber: nextCheckNumber(a, rows),
  toReconcile: rows.filter((t) => t.cleared && !t.reconciled).map((t): [string, number] => [t.date, t.amount]),
});

/**
 * One after the account's last entered check number, or, for an account that has none
 * (lastEnteredCheckNumber -1), after its newest transaction's check number above 0; 1 when there is none.
 */
function nextCheckNumber(a: Entity, rows: Transaction[]): number {
  const last = Number(a.lastEnteredCheckNumber);
  if (Number.isFinite(last) && last >= 0) return last + 1;
  for (const t of rows) {
    const n = Number.parseInt(t.checkNumber ?? '', 10);
    if (n > 0) return n + 1;
  }
  return 1;
}

/** The all-accounts list leaves out what this phone added and has not uploaded: Activity lists those apart. */
const notWaiting = (t: Transaction) => t.state !== 'waiting';

/** Older rows of a register, a page at a time. */
export interface Page {
  rows: Transaction[];
  /** The register has rows past this page. */
  more: boolean;
}

/**
 * The next `count` rows of a register that the view does not list, after the row `before` (null for the first page):
 * an account's (`register` its id) past its newest 60, or the all-accounts register's (`register` 'all') past
 * `activity`, in its order and in whole days, so a page goes on to the end of the day its last row is in. The pages
 * follow on from what the view lists without a row between or twice. A `before` no longer in the register starts again
 * at the first page. With `unreconciled`, the register as desktop shows it with reconciled transactions hidden, paged
 * from its start: its first page is that of `before` null.
 */
export function olderRows(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  register: string,
  before: string | null,
  count: number,
  unreconciled = false,
  rules?: Rules,
): Page {
  const { registers, allAccounts, firstPage } = readRegisters(synced, log, rules);
  const whole = register === 'all' ? allAccounts : (registers.get(register) ?? []);
  // Desktop's register with reconciled transactions hidden (RegisterFilter.filter): paged from its start, as the view's
  // first page has them.
  const rest = unreconciled
    ? whole.filter((t) => !t.reconciled)
    : register === 'all'
      ? allAccounts.slice(firstPage)
      : splitRegister(whole).older;
  const start = rest.findIndex((t) => t.id === before) + 1;
  const end = register === 'all' ? wholeDays(rest, start, count) : start + count;
  return { rows: rest.slice(start, end), more: end < rest.length };
}

/** The running balances last worked out, by the register they are of: read again only when the register is another. */
const balancesOf = new WeakMap<Transaction[], Record<string, number>>();

/**
 * Desktop's Running Balance column: each of an account's transactions
 * (`register` its id) with the account's balance once it is added, in currency units. Desktop adds them in the order its
 * account keeps them: oldest day first, within a day the larger amount
 * first, then check number, payee, category and memo in natural order. A transaction's own balance is the same in
 * whatever order the register shows it. Summed in whole cents (paise), so the last is the account's balance to the
 * cent. None for 'all': desktop offers the column in an account's register only.
 */
export function runningBalances(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  register: string,
): Record<string, number> {
  const { registers, currency } = readRegisters(synced, log);
  const rows = register === 'all' ? undefined : registers.get(register);
  if (!rows) return {};
  const kept = balancesOf.get(rows);
  if (kept) return kept;
  const scale = 10 ** currency.digits;
  const out: Record<string, number> = {};
  let sum = 0;
  for (const t of [...rows].sort(accountOrder)) {
    sum += Math.round(t.amount * scale);
    out[t.id] = sum / scale || 0;
  }
  balancesOf.set(rows, out);
  return out;
}

/** The order desktop keeps an account's transactions in, oldest first. */
function accountOrder(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.amount !== b.amount) return a.amount < b.amount ? 1 : -1;
  return (
    collator.compare(a.checkNumber ?? '', b.checkNumber ?? '') ||
    collator.compare(a.payee, b.payee) ||
    collator.compare(a.category, b.category) ||
    collator.compare(a.memo ?? '', b.memo ?? '') ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** The payees split lines have of their own in the budget as it is shown, `lines` as kept beside it. */
export const linePayeesIn = (synced: ReadonlyMap<string, Entity>, log: Log, lines?: Entries): LinePayees =>
  linePayeesOf(lines ? readRegisters(synced, log).all : [], lines);

/** What a register search shows: the transactions, in the register's order, and their total. */
export interface Results {
  rows: Transaction[];
  /** What each row adds to the total, by id: a split only its lines that match. */
  amounts: Record<string, number>;
  /** In currency units. */
  total: number;
}

/** The transactions as the search sees them, by the read they are of: the sidebar's counts search twice for each change. */
const searchablesOf = new WeakMap<Entity[], ReturnType<typeof searchables>>();

/**
 * Desktop's register search over every transaction of a register ('all': every account's), not only the pages
 * shown: `query` in desktop's search language (src/engine/budget/view/search.ts), and `months` (yyyy-mm, first and last) as
 * desktop's date filter narrows it.
 */
export function searchRows(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  register: string,
  query: string,
  today: string,
  months?: MonthRange,
  { rules, formats, flags, lines }: KeptForSearch = {},
): Results {
  const { all, live, currency, registers, round } = readRegisters(synced, log, rules);
  const shown = new Map<string, Transaction>();
  for (const [id, rows] of registers)
    if (register === 'all' || id === register) for (const t of rows) shown.set(t.id, t);
  const terms = parseSearch(
    query,
    searchContext(
      live,
      currency.dateLocale,
      withLook(currency, chosenLook(formats, currency.locale)).decimal === ',',
      today,
      liveFlagNames(flags),
      linePayeesOf(all, lines),
    ),
  );
  const every = searchablesOf.get(live) ?? searchables(live);
  searchablesOf.set(live, every);
  const items = every.filter(
    (t) => shown.has(t.id) && (!months || (t.date.slice(0, 7) >= months.from && t.date.slice(0, 7) <= months.to)),
  );
  const { amounts, total } = runSearch(terms, items);
  const rows = [...amounts.keys()].map((id) => shown.get(id) as Transaction);
  rows.sort(register === 'all' ? activityOrder : (x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  return { rows, amounts: Object.fromEntries([...amounts].map(([id, n]) => [id, round(n)])), total: round(total) };
}

/** What makes up a category's Activity in a month: the transactions, and on new YNAB's rules the card spending moved in. */
export interface ActivityParts extends Results {
  /** Card spending funded from these categories, moved into a card's payment category (refunds taken back), by category. */
  moved: { categoryId: string; name: string; amount: number }[];
}

/**
 * A category's Activity in `month` (yyyy-mm), piece by piece, as the budget's own math counts it (math.ts's trace): its
 * transactions, newest first, each with what it adds; and, for a card's payment category on new YNAB's rules, what
 * each category's card spending moved into it. `total` is the Activity figure itself, so the pieces always add up to it.
 */
export function activityParts(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  categoryId: string,
  month: string,
  rules: Rules = 'ynab4',
): ActivityParts {
  const { all, byId, currency, row, round } = readRegisters(synced, log, rules);
  const byTransaction = new Map<string, number>();
  const byCategory = new Map<string, number>();
  const take = (into: Map<string, number>, key: string, n: number) => into.set(key, (into.get(key) ?? 0) + n);
  const numbers = computeBudget(all, currency.digits, month, rules, (m, c, part: ActivityPart) => {
    if (m !== month || c !== categoryId) return;
    if ('transaction' in part) take(byTransaction, part.transaction, part.amount);
    else take(byCategory, part.from, part.amount);
  });
  const unit = (n: number) => round(n / 10 ** currency.digits || 0);
  const rows: Transaction[] = [];
  const amounts: Record<string, number> = {};
  for (const [id, n] of byTransaction) {
    const t = byId.get(id);
    if (!t || n === 0) continue;
    rows.push(row(t));
    amounts[id] = unit(n);
  }
  rows.sort(activityOrder);
  const moved = [...byCategory]
    .filter(([, n]) => n !== 0)
    .map(([id, n]) => ({ categoryId: id, name: categoryDisplayName(byId, id) ?? 'Uncategorized', amount: unit(n) }))
    .sort((a, b) => a.amount - b.amount || a.name.localeCompare(b.name));
  const c = numbers.months.find((x) => x.month === month)?.categories.get(categoryId);
  return { rows, amounts, moved, total: c ? unit(-c.spent) : 0 };
}

/** Months, yyyy-mm, from the first to the last. */
export interface MonthRange {
  from: string;
  to: string;
}

/**
 * The months a register's date filter chooses among: from its first
 * transaction's to its last's, or this month for a register with none.
 */
export function registerMonths(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  register: string,
  today: string,
): MonthRange {
  const { registers } = readRegisters(synced, log);
  // Each register is newest first: its last row is its first transaction, its first row its last.
  const ends = [...registers]
    .filter(([id, rows]) => (register === 'all' || id === register) && rows.length)
    .flatMap(([, rows]) => [rows[0].date.slice(0, 7), rows[rows.length - 1].date.slice(0, 7)]);
  if (!ends.length) return { from: today.slice(0, 7), to: today.slice(0, 7) };
  ends.sort();
  return { from: ends[0], to: ends[ends.length - 1] };
}

/** The search desktop's budget drills into for a category: "Category: Master: Name, " (GridToolTip.inferFiltersForRegister). */
export function categorySearch(synced: ReadonlyMap<string, Entity>, log: Log, categoryId: string): string {
  const { byId } = readRegisters(synced, log);
  const name = categoryDisplayName(byId, categoryId);
  return name ? `Category: ${name}, ` : 'Category: , ';
}

/**
 * Each month as the Budget screen shows it, in currency units, with its notes; and the amounts the math found irregular.
 * `nynab`, on new YNAB's rules only: the month we are in, and what the cards owe (cardsOwe), which its targets read.
 */
function readMonths(
  { months, irregular }: BudgetNumbers,
  all: Entity[],
  waiting: Act[],
  digits: number,
  categoryIds: string[],
  targets: Record<string, Target> = {},
  nynab?: { now: string; owed: Record<string, number> },
): { months: Month[]; irregular: string[] } {
  const unit = (n: number) => n / 10 ** digits || 0;
  // A target reads the category's figures in any month since it was made, in the currency's integer units.
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const targetIds = Object.keys(targets).filter((id) => categoryIds.includes(id));
  const progressIn = (month: string): Record<string, TargetProgress> | undefined => {
    if (!targetIds.length) return undefined;
    const found: Record<string, TargetProgress> = {};
    for (const id of targetIds) {
      const figures = (m: string) => {
        const c = byMonth.get(m)?.categories.get(id);
        return c && { budgeted: c.budgeted, activity: -c.spent, available: c.balance };
      };
      const p = targetProgress(
        targets[id],
        month,
        figures,
        10 ** digits,
        nynab && {
          notBegun: month > nynab.now,
          owed: id in nynab.owed ? Math.round(nynab.owed[id] * 10 ** digits) : undefined,
        },
      );
      if (p)
        found[id] = {
          ...p,
          need: unit(p.need),
          asks: unit(p.asks),
          over: unit(p.over),
          ...(p.balance !== undefined && { balance: unit(p.balance) }),
          underfunded: unit(p.underfunded),
          funded: unit(p.funded),
          left: unit(p.left),
          week: p.week == null ? null : unit(p.week),
        };
    }
    return found;
  };
  const notes = new Map<string, { note: string; notes: Record<string, string> }>();
  const notesOf = (month: string) => {
    let n = notes.get(month);
    if (!n) {
      n = { note: '', notes: {} };
      notes.set(month, n);
    }
    return n;
  };
  for (const e of all) {
    if (e.isTombstone || typeof e.note !== 'string' || !e.note.trim()) continue;
    if (e.entityType === 'monthlyBudget') notesOf(String(e.month).slice(0, 7)).note = e.note;
    const month = e.entityType === 'monthlyCategoryBudget' && monthOfCategoryBudget(e.entityId);
    if (month) notesOf(month).notes[String(e.categoryId)] = e.note;
  }
  const schedules = all.filter((e) => e.entityType === 'scheduledTransaction' && !e.isTombstone);
  const shown = months.map((m, i): Month => {
    const prev = months[i - 1];
    const categories: Month['categories'] = Object.fromEntries(
      categoryIds.map((id) => [id, [0, 0, 0] as CategoryMonth]),
    );
    // What covering each category's card overspending would move to each card's payment category (new YNAB's rules).
    const covering: Record<string, number> = {};
    const paid: Record<string, number> = {};
    for (const [id, c] of m.categories) {
      // A payment category's activity is what card spending brought it less what was paid to the card.
      if (nynab && id in nynab.owed && c.spent + (c.cardFunded ?? 0)) paid[id] = unit(c.spent + (c.cardFunded ?? 0));
      if (id !== UNCATEGORIZED)
        for (const [card, n] of Object.entries(c.creditCards ?? {}))
          covering[preYnabDebtCategoryId(card)] = (covering[preYnabDebtCategoryId(card)] ?? 0) + n;
      const row: CategoryMonth = [unit(c.budgeted), unit(-c.spent), unit(c.balance)];
      if (c.handling === 'Confined') row.push('carry');
      else if (c.balance < 0) row.push(c.creditOverspent === -c.balance ? 'credit' : 'cash');
      categories[id] = row;
    }
    // New YNAB's rules: the lines still add up (left − overspent + income − budgeted), and later months' assignments
    // come off as YNAB's screen takes them.
    const later = m.laterAssigned;
    // New YNAB's breakdown, line for line: what last month left before later months took theirs, its cash overspending,
    // the inflows to Ready to Assign in cash accounts, and what the cards bring (YNAB's "Inflow from Debt Account": their
    // inflows to Ready to Assign and last month's credit overspending), which makes the lines add up.
    const income = m.supplementalIncome + m.deferredIncomeFromPreviousMonth;
    const left = prev ? prev.available : 0;
    const overspent = prev ? -prev.totalCarriedOverspending : 0;
    return {
      month: m.month,
      // Desktop's month summary: what last month left, its overspending, this month's income and budget.
      notBudgetedLastMonth: unit(left),
      overspentLastMonth: unit(overspent),
      income: unit(income),
      ...(later !== undefined && { fromDebt: unit(m.available - left + overspent - income + m.totalBudgeted) }),
      budgeted: unit(m.totalBudgeted),
      outflows: unit(-m.totalSpent),
      remaining: unit(m.totalCategoryBalance),
      availableToBudget: unit(m.available - (later ?? 0)),
      ...(later !== undefined && { assignedLater: unit(later) }),
      ...(Object.keys(paid).length && { paid }),
      ...(Object.keys(covering).length && {
        covering: Object.fromEntries(Object.entries(covering).map(([id, n]) => [id, unit(n)])),
      }),
      categories,
      note: notes.get(m.month)?.note ?? '',
      notes: notes.get(m.month)?.notes ?? {},
      hasData: hasRealData(m),
      scheduled: Object.fromEntries(scheduledOutflows(schedules, m.month, digits)),
      upcoming: Object.fromEntries(scheduledNet(schedules, m.month, digits)),
      waiting: [
        ...new Set(
          waiting.flatMap((a) =>
            a.facts
              .filter((f) => f.field === 'budgeted' && monthOfCategoryBudget(f.key) === m.month)
              .map((f) => f.key.slice(`MCB/${m.month}/`.length)),
          ),
        ),
      ],
    };
  });
  const kept = shown.slice(-KEEP_MONTHS);
  if (targetIds.length) for (const m of kept) m.targets = progressIn(m.month);
  if (nynab) {
    const cards = new Set(
      all
        .filter((e) => e.entityType === 'account' && preYnabDebtCategoryId(e.entityId) in nynab.owed)
        .map((e) => e.entityId),
    );
    for (const m of kept) {
      if (m.month < nynab.now) continue;
      const short = Object.entries(nynab.owed).flatMap(([id, owed]) => {
        const by = roundAmount(owed - (m.categories[id]?.[2] ?? 0), digits);
        return !targets[id] && by > 0 ? [[id, by] as const] : [];
      });
      if (short.length) m.cardShort = Object.fromEntries(short);
      // YNAB takes each month's own schedules against that month's Available: a bill never comes off a later month's.
      const paid = scheduledCardPayments(schedules, m.month, digits, cards);
      const bills = [
        ...Object.entries(m.upcoming),
        ...[...paid].map(([card, n]) => [preYnabDebtCategoryId(card), n] as const),
      ].flatMap(([id, net]) => {
        const by = roundAmount(-net - (m.categories[id]?.[2] ?? 0), digits);
        return id !== UNCATEGORIZED && m.categories[id] && net < 0 && by > 0
          ? [[id, { due: -net, short: by }] as const]
          : [];
      });
      if (bills.length) m.bills = Object.fromEntries(bills);
    }
  }
  return { months: kept, irregular };
}

/** What the screens call the Pre-YNAB Debt group on new YNAB's rules, where it holds the cards' payment categories. */
/**
 * The budget's categories as the screens list them, in desktop's order: Income first, then each group's, and the hidden
 * ones apart; on new YNAB's rules the cards' payment categories too. Read from the live entities by type (`ofType`), so
 * a first open can list them from the full file alone before its diffs are in (session.ts, the first read's outline).
 */
export function categoryListsOf(
  ofType: (type: string) => Entity[],
  rules: Rules,
): { categories: Category[]; hiddenCategories: Category[]; groups: CategoryGroup[] } {
  const byIndex = (a: Entity, b: Entity) => Number(a.sortableIndex ?? 0) - Number(b.sortableIndex ?? 0);
  const openAccounts = ofType('account')
    .filter((e) => !e.hidden)
    .sort(byIndex);
  const masterOf = new Map(ofType('category').map((e) => [e.entityId, String(e.masterCategoryId)]));
  const masters = new Map(
    ofType('masterCategory')
      .filter((m) => !isBuiltInMaster(m.entityId))
      .map((m) => [m.entityId, m]),
  );
  const masterOrder = [...masters.values()].sort(byIndex).map((m) => m.entityId);
  const categories: Category[] = [
    { id: IMMEDIATE_INCOME, name: MONEY_WORDS[rules].income, group: MONEY_WORDS[rules].incomeGroup, income: true },
    // New YNAB's rules count all income the month it comes in, so there is no next month to pick. A transaction already
    // in it keeps its name, and counts this month.
    ...(rules === 'nynab'
      ? []
      : [{ id: DEFERRED_INCOME, name: 'Income for next month', group: 'Income', income: true }]),
    ...ofType('category')
      .filter((e) => e.masterCategoryId !== HIDDEN_MASTER && masters.has(String(e.masterCategoryId)))
      .sort(
        (a, b) =>
          masterOrder.indexOf(String(a.masterCategoryId)) - masterOrder.indexOf(String(b.masterCategoryId)) ||
          byIndex(a, b),
      )
      .map((s) => ({
        id: s.entityId,
        name: String(s.name ?? ''),
        group: String(masters.get(String(s.masterCategoryId))?.name ?? ''),
        income: false,
        ...noteOf(s),
      })),
  ];
  // Hidden categories stay in the month totals (the math reads them), but live under a group of their own, names unmangled.
  const hiddenCategories: Category[] = ofType('category')
    .filter((e) => e.masterCategoryId === HIDDEN_MASTER)
    .sort(byIndex)
    .map((s) => ({
      id: s.entityId,
      name: unmangleHiddenName(String(s.name ?? '')),
      group: 'Hidden Categories',
      income: false,
      ...noteOf(s),
    }));

  const groups: CategoryGroup[] = masterOrder
    .filter((id) => id !== HIDDEN_MASTER)
    .map((id) => ({
      id,
      name: String(masters.get(id)?.name ?? ''),
      ...noteOf(masters.get(id)),
      debt: id === PRE_YNAB_DEBT_MASTER,
      categories: categories.filter((c) => !c.income && String(masterOf.get(c.id)) === id),
    }));
  if (rules === 'nynab') cardPayments(categories, groups, openAccounts);
  return { categories, hiddenCategories, groups };
}

/** An entity's own note, trimmed, when it has one. */
const noteOf = (e: Entity | undefined): { note?: string } => {
  const note = typeof e?.note === 'string' ? e.note.trim() : '';
  return note ? { note } : {};
};

export const CARD_PAYMENTS_GROUP = 'Credit Card Payments';

/**
 * New YNAB's rules: every open card or line of credit on budget has a payment category (its Pre-YNAB Debt category), listed in the debt
 * group under new YNAB's name. One not in the file yet is listed all the same; assigning money to it makes it.
 */
function cardPayments(categories: Category[], groups: CategoryGroup[], openAccounts: Entity[]) {
  let group = groups.find((g) => g.id === PRE_YNAB_DEBT_MASTER);
  if (!group) {
    group = { id: PRE_YNAB_DEBT_MASTER, name: CARD_PAYMENTS_GROUP, debt: true, categories: [] };
    groups.unshift(group);
  }
  group.name = CARD_PAYMENTS_GROUP;
  for (const c of group.categories) c.group = CARD_PAYMENTS_GROUP;
  const listed = new Set(categories.map((c) => c.id));
  // In the category list they follow the group's own, or Income when the group is new (desktop puts Pre-YNAB Debt first).
  const last = group.categories.at(-1);
  let at = last ? categories.indexOf(last) + 1 : categories.filter((c) => c.income).length;
  for (const a of openAccounts) {
    const id = preYnabDebtCategoryId(a.entityId);
    if (!isCardType(a.accountType) || a.onBudget === false || listed.has(id)) continue;
    const row: Category = {
      id,
      name: String(a.accountName ?? '').replaceAll(':', '-'),
      group: CARD_PAYMENTS_GROUP,
      income: false,
    };
    group.categories.push(row);
    categories.splice(at++, 0, row);
  }
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Desktop's payee order: case doesn't count and accents do. In English, so every phone lists them alike.
 */
const payeeCollator = new Intl.Collator('en', { sensitivity: 'accent' });

/**
 * Desktop's all-accounts order: newest day first;
 * within a day the larger amount first, then payee, category and memo in natural order, then cleared first, then by id.
 */
export function activityOrder(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.amount !== b.amount) return a.amount < b.amount ? 1 : -1;
  return (
    collator.compare(a.payee, b.payee) ||
    collator.compare(a.category, b.category) ||
    collator.compare(a.memo ?? '', b.memo ?? '') ||
    Number(b.cleared) - Number(a.cleared) ||
    // Rows alike in all desktop compares keep one order, whatever order they were read in.
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
