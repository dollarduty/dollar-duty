// Reading and writing the budget's records as desktop shapes them: transactions and their splits and transfers, schedules,
// accounts, payees, categories. The table of fields (fields.ts) is made of these.
import { makeRoom } from '../../core/room';
import { decimalDigits, roundAmount } from '../../core/currency';
import { culturesOfCurrency, desktopCulture } from '../../core/desktop-cultures';
import type { Frequency } from '../../core/schedule';
import {
  BUILT_IN_MASTER_INDEXES,
  categoryBudgetId,
  DEFERRED_INCOME,
  flagOf,
  HIDDEN_MASTER,
  IMMEDIATE_INCOME,
  isBuiltInMaster,
  isCleared,
  monthBudgetId,
  monthOfCategoryBudget,
  PRE_YNAB_DEBT_MASTER,
  PRE_YNAB_DEBT_MASTER_NAME,
  preYnabDebtCategoryId,
  RESERVED_IMPORT_PAYEES,
  sortableIndexBetween,
  SPLIT,
  transferPartnerId,
  transferPayeeId,
} from '../../core/schema';
import type { Editing, Entity } from '../../sync';
import type {
  AccountDraft,
  BudgetFormats,
  CategoryDraft,
  Ctx,
  Draft,
  Fact,
  Field,
  Line,
  ScheduleDraft,
} from '../model';

export const text = (s: unknown) => (typeof s === 'string' ? s.trim() : '');
export const payeeName = (p: Draft['payee']) => p?.name.trim().toLowerCase() ?? '';

export const transaction = (c: Ctx, id: string) => {
  const e = c.live(id);
  return e?.entityType === 'transaction' ? e : undefined;
};

/** Desktop's matched pair, an import matched to one entered by hand: approving it unmatches them, which Dollar Duty leaves to desktop. */
export const isMatched = (e: Entity) => Array.isArray(e.matchedTransactions) && e.matchedTransactions.length > 0;

/**
 * What approving a transaction writes: it becomes accepted, and so does the other side
 * of its transfer when that side points back at it, isn't matched and isn't accepted yet. Nothing when it's accepted.
 */
export function approvalFacts(c: Ctx, id: string): Fact[] {
  const e = transaction(c, id);
  if (e?.accepted !== false) return [];
  const facts: Fact[] = [{ key: id, field: 'accepted', before: false, after: true }];
  const other = e.transferTransactionId ? transaction(c, String(e.transferTransactionId)) : undefined;
  if (other && other.transferTransactionId === id && !isMatched(other) && other.accepted === false)
    facts.push({ key: other.entityId, field: 'accepted', before: false, after: true });
  return facts;
}

export const scheduled = (c: Ctx, id: string) => {
  const e = c.live(id);
  return e?.entityType === 'scheduledTransaction' ? e : undefined;
};

/** A transaction or a scheduled one: the fields they share are read and written alike. */
export const entry = (c: Ctx, id: string) => transaction(c, id) ?? scheduled(c, id);

/** A field of a transaction, or of a scheduled one. Date, amount and memo are the same on both sides of a transfer. */
export function onTx<V>(
  read: (e: Entity, c: Ctx) => V,
  same: (a: V, b: V, c: Ctx) => boolean,
  patch: (v: V, e: Entity, c: Ctx) => Partial<Entity>,
  mirror = false,
): Field<V> {
  return {
    read: (c, id) => {
      const e = entry(c, id);
      return e && read(e, c);
    },
    same,
    write: (c, id, v) => {
      // biome-ignore lint/style/noNonNullAssertion: a field is written only on a transaction the log already holds
      const e = { ...entry(c, id)! };
      const p = patch(v, e, c);
      c.replica.write(id, p);
      const partner = mirror && e.transferTransactionId ? transaction(c, String(e.transferTransactionId)) : undefined;
      if (partner) c.replica.write(partner.entityId, 'amount' in p ? { amount: -Number(p.amount) } : p);
      if (mirror && !('amount' in p)) followTransferLines(c, e, p);
      return undefined;
    },
  };
}

/** A month's or a category-month's entity, created with desktop's defaults (and the month before it) when missing. */
export function cell(c: Ctx, id: string, patch: Partial<Entity>) {
  const month = monthOfCategoryBudget(id) ?? id.slice('MB/'.length);
  const monthId = monthBudgetId(month);
  if (!c.live(monthId))
    c.replica.write(monthId, { entityType: 'monthlyBudget', month: `${month}-01`, note: null, isTombstone: false });
  if (c.live(id)) return void c.replica.write(id, patch);
  // Spec A9: a row is never written inside its month. A deleted row keeps its carry-overspending setting.
  const before = c.replica.entities.get(id);
  c.replica.write(id, {
    entityType: 'monthlyCategoryBudget',
    categoryId: id.slice(`MCB/${month}/`.length),
    parentMonthlyBudgetId: monthId,
    budgeted: 0,
    overspendingHandling: before?.overspendingHandling ?? null,
    note: null,
    isTombstone: false,
    ...patch,
  });
}

/**
 * Whether a transfer's category is kept on this side of it: on the budget's side of money leaving or entering the
 * budget. The other side of a split's transfer line has its category from the line.
 */
export function transferTakesCategory(c: Ctx, e: Entity): boolean {
  const to = draftOf(c, e).transferAccountId;
  return Boolean(
    to &&
      c.live(String(e.accountId))?.onBudget !== false &&
      c.live(to)?.onBudget === false &&
      !isSplitLineTransfer(c, e),
  );
}

/** A transaction as the phone would enter it again. */
export function draftOf(c: Ctx, e: Entity): Draft {
  const transfer = e.transferTransactionId ? ((e.targetAccountId as string | null) ?? null) : null;
  return {
    accountId: String(e.accountId),
    transferAccountId: transfer,
    date: String(e.date),
    amount: c.round(Number(e.amount ?? 0)),
    payee: transfer || !e.payeeId ? null : { id: String(e.payeeId), name: text(c.live(String(e.payeeId))?.name) },
    categoryId: (e.categoryId as string | null) ?? null,
    memo: text(e.memo),
    ...(text(e.checkNumber) && { checkNumber: text(e.checkNumber) }),
    cleared: isCleared(e.cleared),
    flag: (e.flag as string | null) ?? null,
    ...(e.categoryId === SPLIT && { lines: linesOf(c, e) }),
  };
}

export const subsOf = (e: Entity) =>
  ((e.subTransactions as Entity[] | null | undefined) ?? []).filter((s) => !s.isTombstone);

/** A split's lines, in its order. */
export const linesOf = (c: Ctx, e: Entity): Line[] =>
  subsOf(e).map((s) => ({
    id: s.entityId,
    categoryId: (s.categoryId as string | null) ?? null,
    amount: c.round(Number(s.amount ?? 0)),
    memo: text(s.memo),
    ...(s.targetAccountId ? { transferAccountId: String(s.targetAccountId) } : {}),
  }));

/**
 * A split's lines as the budget keeps them, or null when one can't be: a line's category is a category, income, or none,
 * and a transfer line goes to another account of the budget. A transfer line keeps its category only when the money
 * leaves the budget (on budget to off), as desktop's transfers do.
 */
export function checkLines(c: Ctx, lines: Line[], accountId: string): Line[] | null {
  const account = (id: string) => {
    const e = c.live(id);
    return e?.entityType === 'account' ? e : undefined;
  };
  const categoryOk = (id: string | null) =>
    id === null || id === IMMEDIATE_INCOME || id === DEFERRED_INCOME || c.live(id)?.entityType === 'category';
  if (
    !lines.every(
      (l) =>
        Number.isFinite(l.amount) &&
        categoryOk(l.categoryId) &&
        (!l.transferAccountId || (l.transferAccountId !== accountId && account(l.transferAccountId))),
    )
  )
    return null;
  const onBudget = account(accountId)?.onBudget !== false;
  return lines.map((l) => {
    const to = l.transferAccountId || null;
    const keepsCategory = !to || (onBudget && account(to)?.onBudget === false);
    return {
      id: l.id,
      categoryId: keepsCategory ? l.categoryId : null,
      amount: c.round(l.amount),
      memo: l.memo.trim(),
      ...(to ? { transferAccountId: to } : {}),
      ...(l.payee !== undefined && !to && { payee: l.payee }),
    };
  });
}

/** Whether a line of the split moves money to another account. */
export const splitHasTransfer = (e: Entity) =>
  subsOf(e).some((s) => Boolean(s.transferTransactionId || s.targetAccountId));

/**
 * The other side of a split's transfer line: a transaction whose transfer partner is a line, not a transaction. Desktop
 * keeps the two alike: its date goes to the split and its memo to
 * the line. Its amount desktop gives the line but not the split, leaving lines that don't add up, so Dollar Duty changes
 * the amount only in the split.
 */
export const isSplitLineTransfer = (c: Ctx, e: Entity) =>
  Boolean(
    e.entityType === 'transaction' && e.transferTransactionId && !transaction(c, String(e.transferTransactionId)),
  );

/**
 * A split's lines as desktop writes them, inside the transaction `id`. A line already in it keeps
 * its id and whatever else desktop gave it (a payee); a new one's id is made from `seed`. A line left without a
 * version is new or changed, and the replica versions it. A transaction's transfer line names its other side, which
 * keeps its id while the line stays a transfer (desktop moves it to the new account); a schedule's names none, since
 * desktop makes the other side only when it enters one.
 */
export function subTransactions(
  c: Ctx,
  id: string,
  lines: Line[],
  seed: string,
  newId?: (i: number) => string,
  schedule = false,
): Entity[] {
  const had = new Map(
    subsOf(c.replica.entities.get(id) ?? { entityId: id, entityType: 'transaction' }).map((s) => [s.entityId, s]),
  );
  const taken = new Set(had.keys());
  return lines.map((l, i) => {
    const to = l.transferAccountId || null;
    const fields = {
      amount: c.round(l.amount),
      categoryId: l.categoryId,
      memo: l.memo.trim() || null,
      targetAccountId: to,
    };
    const old = l.id ? had.get(l.id) : undefined;
    if (old) {
      had.delete(old.entityId);
      const otherSide =
        schedule || !to
          ? null
          : old.transferTransactionId
            ? String(old.transferTransactionId)
            : otherSideId(c, old.entityId);
      if (
        old.amount === fields.amount &&
        ((old.categoryId as string | null) ?? null) === fields.categoryId &&
        (old.memo ?? null) === fields.memo &&
        ((old.targetAccountId as string | null) ?? null) === to &&
        ((old.transferTransactionId as string | null) ?? null) === otherSide
      )
        return old;
      const { entityVersion: _, ...rest } = old;
      return { ...rest, ...fields, transferTransactionId: otherSide };
    }
    let n = 0;
    let lineId = newId?.(i) ?? idFromSeed(`${seed}/${id}/${i}`);
    while (taken.has(lineId)) lineId = idFromSeed(`${seed}/${id}/${i}#${++n}`);
    taken.add(lineId);
    return {
      entityId: lineId,
      entityType: 'subTransaction',
      parentTransactionId: id,
      ...fields,
      transferTransactionId: schedule || !to ? null : otherSideId(c, lineId),
      checkNumber: null,
      isTombstone: false,
      madeWithKnowledge: null,
    };
  });
}

/** The id of a transfer line's other side: `<line>_T_<n>`, the first n no entity has (a deleted one included). */
function otherSideId(c: Ctx, lineId: string): string {
  let n = 0;
  while (c.replica.entities.has(`${lineId}_T_${n}`)) n++;
  return `${lineId}_T_${n}`;
}

/**
 * After a split's lines (or its date) changed from `before`: each transfer
 * line's other side is made, or moved to its account with the line's amount and memo and the split's date;
 * the other side of a line removed, or no longer a transfer, is deleted. A new
 * other side is uncleared and approved, as desktop makes one. A deleted split leaves none.
 *
 * Desktop's own shapes (goldens `desktop-split-transfer`, `sync-split-transfer`): the line has `targetAccountId` and
 * `transferTransactionId: "<line>_T_0"`; the other side is that transaction, in the target account, with payee
 * `Payee/Transfer:<split's account>`, the line's memo, the negated amount and the split's date. A line removed is left out
 * of the split's list, not tombstoned; its other side is tombstoned. A scheduled split's line has `targetAccountId` and no
 * other side until it is entered. Editing the other side in desktop's own register changes the line but leaves the
 * split's amount as it was, so its lines may no longer add up.
 */
export function syncOtherSides(c: Ctx, parentId: string, before: Entity[]) {
  const parent = c.live(parentId);
  const now = parent?.entityType === 'transaction' && parent.categoryId === SPLIT ? subsOf(parent) : [];
  const kept = new Set<string>();
  for (const s of now) {
    if (!s.transferTransactionId || !s.targetAccountId || !parent) continue;
    const id = String(s.transferTransactionId);
    kept.add(id);
    const e = c.live(id);
    // Deleted by another device while the line still names it: left as it is, never brought back.
    if (!e && c.replica.entities.has(id)) continue;
    const want: Partial<Entity> = {
      accountId: String(s.targetAccountId),
      date: parent.date,
      memo: (s.memo as string | null | undefined) ?? null,
      amount: c.round(-Number(s.amount ?? 0)),
      payeeId: transferPayee(c, String(parent.accountId)),
      targetAccountId: parent.accountId,
      transferTransactionId: s.entityId,
    };
    if (!e) {
      c.replica.write(id, {
        entityType: 'transaction',
        ...want,
        categoryId: null,
        cleared: 'Uncleared',
        accepted: true,
        flag: null,
        checkNumber: null,
        isTombstone: false,
      });
      continue;
    }
    const patch = Object.fromEntries(Object.entries(want).filter(([k, v]) => (e[k] ?? null) !== v));
    if (Object.keys(patch).length) c.replica.write(id, patch);
  }
  for (const s of before) {
    const id = s.transferTransactionId ? String(s.transferTransactionId) : null;
    if (id && !kept.has(id) && transaction(c, id)?.transferTransactionId === s.entityId)
      c.replica.write(id, { isTombstone: true });
  }
}

/** The split holding the line `lineId`, live. */
function splitOfLine(c: Ctx, lineId: string): Entity | undefined {
  for (const e of c.replica.entities.values())
    if (
      e.entityType === 'transaction' &&
      !e.isTombstone &&
      e.categoryId === SPLIT &&
      subsOf(e).some((s) => s.entityId === lineId)
    )
      return e;
  return undefined;
}

/**
 * After a date or memo was written on `e` (as it was before): a split's date goes to its lines' other sides, and the
 * other side of a line gives its date to the split (and so to the split's other sides) and its memo to the line.
 */
function followTransferLines(c: Ctx, e: Entity, p: Partial<Entity>) {
  if (e.entityType !== 'transaction') return;
  if (e.categoryId === SPLIT) {
    if ('date' in p) syncOtherSides(c, e.entityId, subsOf(e));
    return;
  }
  if (!e.transferTransactionId || transaction(c, String(e.transferTransactionId))) return;
  const lineId = String(e.transferTransactionId);
  const split = splitOfLine(c, lineId);
  if (!split) return;
  if ('date' in p && split.date !== p.date) c.replica.write(split.entityId, { date: p.date });
  if ('memo' in p) {
    const subs = (split.subTransactions as Entity[]).map((s) => {
      if (s.entityId !== lineId || (s.memo ?? null) === (p.memo ?? null)) return s;
      const { entityVersion: _, ...rest } = s;
      return { ...rest, memo: p.memo ?? null };
    });
    if (subs.some((s, i) => s !== (split.subTransactions as Entity[])[i]))
      c.replica.write(split.entityId, { subTransactions: subs });
  }
  syncOtherSides(c, split.entityId, subsOf(split));
}

export function transferPayee(c: Ctx, accountId: string) {
  const id = transferPayeeId(accountId);
  if (!c.live(id))
    c.replica.write(id, {
      entityType: 'payee',
      name: `Transfer : ${text(c.replica.entities.get(accountId)?.accountName)}`,
      enabled: true,
      autoFillCategoryId: null,
      autoFillAmount: 0,
      autoFillMemo: null,
      targetAccountId: accountId,
      isTombstone: false,
    });
  return id;
}

/**
 * What a payee learns from each transaction entered, as in desktop: an enabled
 * payee takes the transaction's category (when it has one), memo and amount as what it fills in next time. A split's
 * category is never stored: when the payee's category is the split one, the saved one stays as it was.
 */
function learnAutofill(c: Ctx, id: string) {
  const e = transaction(c, id);
  const payee = e?.payeeId ? c.live(String(e.payeeId)) : undefined;
  if (!e || payee?.entityType !== 'payee' || payee.enabled === false) return;
  const had = {
    autoFillCategoryId: (payee.autoFillCategoryId as string | null | undefined) ?? null,
    autoFillMemo: (payee.autoFillMemo as string | null | undefined) ?? null,
    autoFillAmount: c.round(Number(payee.autoFillAmount ?? 0)),
  };
  const now = {
    autoFillCategoryId:
      e.categoryId === SPLIT
        ? had.autoFillCategoryId
        : ((e.categoryId as string | null | undefined) ?? had.autoFillCategoryId),
    autoFillMemo: (e.memo as string | null | undefined) ?? null,
    autoFillAmount: c.round(Number(e.amount ?? 0)),
  };
  // All three together, as desktop writes a payee: a payee is never sent with only some of them.
  if (
    now.autoFillCategoryId !== had.autoFillCategoryId ||
    now.autoFillMemo !== had.autoFillMemo ||
    now.autoFillAmount !== had.autoFillAmount
  )
    c.replica.write(payee.entityId, now);
}

/** Adds a transaction, or both sides of a transfer, and its payee learns from it as desktop's does. */
export function create(c: Ctx, id: string, t: Draft): string | undefined {
  // Created once only: an id already in the budget is this transaction, sent before, maybe changed or deleted since.
  if (c.replica.entities.has(id)) return;
  const why = add(c, id, t);
  if (!why) noteCheckNumber(c, t.accountId, t.checkNumber);
  // A schedule's transaction is entered by desktop's scheduler, which leaves the payee as it was.
  if (!why && !t.entered) learnAutofill(c, id);
  return why;
}

/**
 * A check number entered or changed in an account that reads as a number above
 * 0 becomes the account's last entered one, which desktop fills in one after.
 */
export function noteCheckNumber(c: Ctx, accountId: string, checkNumber: string | null | undefined) {
  const n = Number.parseInt(checkNumber ?? '', 10);
  if (n > 0 && c.live(accountId)?.entityType === 'account') c.replica.write(accountId, { lastEnteredCheckNumber: n });
}

/** Writes a new transaction, or both sides of a transfer (the other side gets desktop's id for it). */
export function add(c: Ctx, id: string, t: Draft): string | undefined {
  const isAccount = (a: string) => c.live(a)?.entityType === 'account';
  if (!isAccount(t.accountId)) return 'Account not found in the budget';
  const base = {
    entityType: 'transaction',
    date: t.date,
    memo: t.memo.trim() || null,
    accepted: t.entered?.accepted ?? true,
    checkNumber: null,
    isTombstone: false,
    ...(t.entered && { dateEnteredFromSchedule: t.entered.on }),
  };
  const amount = c.round(t.amount);
  const cleared = t.reconciled ? 'Reconciled' : t.cleared ? 'Cleared' : 'Uncleared';
  const to = t.transferAccountId;
  // The check number is this side's alone: the other side of a transfer has none.
  const checkNumber = t.checkNumber?.trim() || null;
  // A starting balance owed: desktop creates the account's Pre-YNAB Debt category as the transaction takes it.
  if (t.categoryId === preYnabDebtCategoryId(t.accountId) && !c.live(t.categoryId)) {
    const why = debtCategory(c, t.accountId);
    if (why) return why;
  }
  if (t.lines?.length) {
    // A split: its lines make up its amount (desktop's split editor), each line with an id of its own.
    // The lines of an entered schedule are named `<id>_<n>`.
    const subs = subTransactions(c, id, t.lines, id, t.entered && ((i) => `${id}_${i}`));
    const total = c.round(subs.reduce((sum, s) => sum + Number(s.amount), 0));
    c.replica.write(id, {
      ...base,
      accountId: t.accountId,
      amount: total,
      payeeId: c.payee(t.payee, null),
      categoryId: SPLIT,
      cleared,
      checkNumber,
      flag: flagOf(t.flag),
      targetAccountId: null,
      transferTransactionId: null,
      subTransactions: subs,
    });
    return void syncOtherSides(c, id, []);
  }
  if (!to)
    return void c.replica.write(id, {
      ...base,
      accountId: t.accountId,
      amount,
      payeeId: c.payee(t.payee, t.categoryId),
      categoryId: t.categoryId,
      cleared,
      checkNumber,
      flag: flagOf(t.flag),
      targetAccountId: null,
      transferTransactionId: null,
    });
  if (!isAccount(to)) return 'Transfer account not found in the budget';
  // A category stays only on the budget side of money leaving or entering the budget.
  // biome-ignore lint/style/noNonNullAssertion: the draft's accounts were checked to exist before create
  const onBudget = (a: string) => c.live(a)!.onBudget !== false;
  const crosses = onBudget(t.accountId) !== onBudget(to);
  const other = transferPartnerId(id);
  const [thisPayee, otherPayee] = [transferPayee(c, to), transferPayee(c, t.accountId)];
  c.replica.write(id, {
    ...base,
    accountId: t.accountId,
    amount,
    payeeId: thisPayee,
    categoryId: crosses && onBudget(t.accountId) ? t.categoryId : null,
    cleared,
    checkNumber,
    flag: flagOf(t.flag),
    targetAccountId: to,
    transferTransactionId: other,
  });
  c.replica.write(other, {
    ...base,
    accountId: to,
    amount: -amount,
    payeeId: otherPayee,
    categoryId: crosses && onBudget(to) ? t.categoryId : null,
    cleared: 'Uncleared',
    flag: null,
    targetAccountId: t.accountId,
    transferTransactionId: id,
  });
}

/** A scheduled transaction as the phone would enter it again. */
export function scheduleDraftOf(c: Ctx, e: Entity): ScheduleDraft {
  const { cleared: _, ...d } = draftOf(c, { ...e, transferTransactionId: e.targetAccountId ? 'scheduled' : null });
  return { ...d, frequency: e.frequency as Frequency };
}

/**
 * Adds a scheduled transaction as desktop's register adds one: uncleared and
 * accepted. A transfer names the other account's transfer payee, and keeps a category only where money leaves or
 * enters the budget; desktop makes no other side until it is entered. A split's lines ride inside it.
 */
export function createSchedule(c: Ctx, id: string, s: ScheduleDraft, startDay: number): string | undefined {
  // Made once; a deleted one brought back keeps its id, as one entity desktop loads again.
  if (c.live(id)) return;
  const isAccount = (a: string) => c.live(a)?.entityType === 'account';
  if (!isAccount(s.accountId)) return 'Account not found in the budget';
  const to = s.transferAccountId;
  if (to && !isAccount(to)) return 'Transfer account not found in the budget';
  // biome-ignore lint/style/noNonNullAssertion: the accounts were checked to exist
  const onBudget = (a: string) => c.live(a)!.onBudget !== false;
  const base = {
    entityType: 'scheduledTransaction',
    date: s.date,
    frequency: s.frequency,
    twiceAMonthStartDay: startDay,
    memo: s.memo.trim() || null,
    cleared: 'Uncleared',
    accepted: true,
    checkNumber: null,
    flag: flagOf(s.flag),
    accountId: s.accountId,
    transferTransactionId: null,
    isTombstone: false,
  };
  if (s.lines?.length) {
    const subs = subTransactions(c, id, s.lines, id, undefined, true);
    return void c.replica.write(id, {
      ...base,
      amount: c.round(subs.reduce((sum, l) => sum + Number(l.amount), 0)),
      payeeId: c.payee(s.payee, null),
      categoryId: SPLIT,
      targetAccountId: null,
      subTransactions: subs,
    });
  }
  if (!to)
    return void c.replica.write(id, {
      ...base,
      amount: c.round(s.amount),
      payeeId: c.payee(s.payee, s.categoryId),
      categoryId: s.categoryId,
      targetAccountId: null,
      subTransactions: null,
    });
  const crosses = onBudget(s.accountId) !== onBudget(to);
  c.replica.write(id, {
    ...base,
    amount: c.round(s.amount),
    payeeId: transferPayee(c, to),
    categoryId: crosses && onBudget(s.accountId) ? s.categoryId : null,
    targetAccountId: to,
    subTransactions: null,
  });
}

/** The live entities of a type. */
export const liveOf = (c: Ctx, type: string) =>
  [...c.replica.entities.values()].filter((e) => e.entityType === type && !e.isTombstone);
export const indexOf = (e: Entity) => Number(e.sortableIndex ?? 0);
/** The sortableIndex desktop gives an item added at the end of `items`. */
const atEnd = (items: Entity[]) => sortableIndexBetween(items.length ? Math.max(...items.map(indexOf)) : null, null);

/**
 * Desktop's Pre-YNAB Debt category for an account: under the Pre-YNAB
 * Debt master category, made right after Uncategorized when missing, named for the account, with overspending
 * confined in the budget's first month. Returns why it can't be made, if it can't.
 */
/** Why an account's Pre-YNAB Debt category can't be made in this budget, if it can't; checked before an account owing money is added. */
export function debtCategoryProblem(c: Ctx): string | undefined {
  if (c.live(PRE_YNAB_DEBT_MASTER))
    return atEnd(liveOf(c, 'category').filter((e) => e.masterCategoryId === PRE_YNAB_DEBT_MASTER)) === null
      ? 'Desktop would renumber the Pre-YNAB Debt categories to make room'
      : undefined;
  return debtMasterIndex(c) === null ? 'Desktop would renumber the groups to make room for Pre-YNAB Debt' : undefined;
}

/** Desktop's master list, in order, holds Uncategorized at 0 and Income and its internal category after it
 * (which it makes itself), then the budget's own; Pre-YNAB Debt goes between Uncategorized and the next. */
function debtMasterIndex(c: Ctx): number | null {
  const next = Math.min(
    ...BUILT_IN_MASTER_INDEXES.slice(1),
    ...liveOf(c, 'masterCategory')
      .map(indexOf)
      .filter((i) => i >= 0),
  );
  return sortableIndexBetween(0, next);
}

/** An account's Pre-YNAB Debt category, made as desktop makes it when it is missing; why it can't be, if it can't. A card's
 * payment category under new YNAB's rules is this one. */
export function ensureDebtCategory(c: Ctx, accountId: string): string | undefined {
  return c.live(preYnabDebtCategoryId(accountId)) ? undefined : debtCategory(c, accountId);
}

export function debtCategory(c: Ctx, accountId: string): string | undefined {
  if (!c.live(PRE_YNAB_DEBT_MASTER)) {
    const sortableIndex = debtMasterIndex(c);
    if (sortableIndex === null) return 'Desktop would renumber the groups to make room for Pre-YNAB Debt';
    c.replica.write(PRE_YNAB_DEBT_MASTER, {
      entityType: 'masterCategory',
      name: PRE_YNAB_DEBT_MASTER_NAME,
      type: 'OUTFLOW',
      deleteable: true,
      expanded: true,
      sortableIndex,
      isTombstone: false,
    });
  }
  const sortableIndex = atEnd(liveOf(c, 'category').filter((e) => e.masterCategoryId === PRE_YNAB_DEBT_MASTER));
  if (sortableIndex === null) return 'Desktop would renumber the Pre-YNAB Debt categories to make room';
  const id = preYnabDebtCategoryId(accountId);
  c.replica.write(id, {
    entityType: 'category',
    name: text(c.live(accountId)?.accountName).replaceAll(':', '-'),
    type: 'OUTFLOW',
    masterCategoryId: PRE_YNAB_DEBT_MASTER,
    sortableIndex,
    isTombstone: false,
  });
  const first = liveOf(c, 'monthlyBudget')
    .map((e) => String(e.month).slice(0, 7))
    .sort()[0];
  if (first) cell(c, categoryBudgetId(first, id), { overspendingHandling: 'Confined' });
}

/** Adds an account as desktop's Add Account does: at the end of the list, with its transfer payee. */
export function addAccount(c: Ctx, id: string, a: AccountDraft): string | undefined {
  // Created once only, as a transaction is.
  if (c.replica.entities.has(id)) return;
  const sortableIndex = atEnd(liveOf(c, 'account'));
  if (sortableIndex === null) return 'Desktop would renumber the accounts to make room';
  c.replica.write(id, {
    entityType: 'account',
    accountName: a.name.trim(),
    accountType: a.type,
    onBudget: a.onBudget,
    hidden: false,
    note: null,
    sortableIndex,
    lastEnteredCheckNumber: -1,
    lastReconciledBalance: 0,
    lastReconciledDate: null,
    isTombstone: false,
  });
  transferPayee(c, id);
}

/** A property of an account, as desktop's account editor (AccountEditTooltip) sets it; undefined once the account is gone. */
export function onAccount<V>(
  read: (e: Entity) => V,
  same: (a: V, b: V) => boolean,
  write: (c: Ctx, id: string, v: V) => string | undefined,
): Field<V> {
  return {
    read: (c, id) => {
      const e = c.live(id);
      return e?.entityType === 'account' ? read(e) : undefined;
    },
    same,
    write,
  };
}

/**
 * Renames an account, as desktop does: its transfer payee follows it, and so does its Pre-YNAB Debt category.
 */
export function renameAccount(c: Ctx, id: string, name: string): string | undefined {
  const debt = c.live(preYnabDebtCategoryId(id));
  // A hidden debt category takes a mangled name desktop builds from its old place; that is left to desktop.
  if (debt && debt.masterCategoryId !== PRE_YNAB_DEBT_MASTER)
    return 'The account’s debt category is hidden; rename it on desktop';
  c.replica.write(id, { accountName: name.trim() });
  if (c.live(transferPayeeId(id))) c.replica.write(transferPayeeId(id), { name: `Transfer : ${name.trim()}` });
  if (debt) c.replica.write(debt.entityId, { name: name.trim().replaceAll(':', '-') });
}

/** Hides or shows an account; its transfer payee is switched off while hidden. */
export function hideAccount(c: Ctx, id: string, hidden: boolean): undefined {
  c.replica.write(id, { hidden });
  if (c.live(transferPayeeId(id))) c.replica.write(transferPayeeId(id), { enabled: !hidden });
}

/**
 * Why desktop won't delete an account, or null: it still has transactions or
 * scheduled ones. A scheduled transfer to it from another account, which desktop would quietly empty, is left to desktop.
 */
export function accountInUse(entities: Iterable<Entity>, id: string): 'transactions' | 'scheduled' | null {
  let scheduled = false;
  for (const e of entities) {
    if (e.isTombstone) continue;
    if (e.entityType === 'transaction' && e.accountId === id) return 'transactions';
    if (
      e.entityType === 'scheduledTransaction' &&
      (e.accountId === id ||
        e.targetAccountId === id ||
        ((e.subTransactions as Entity[] | undefined) ?? []).some((s) => !s.isTombstone && s.targetAccountId === id))
    )
      scheduled = true;
  }
  return scheduled ? 'scheduled' : null;
}

/** Deletes an account as desktop does: it and its transfer payee. Its Pre-YNAB Debt category stays. */
export function deleteAccount(c: Ctx, id: string, deleted: boolean): string | undefined {
  if (!deleted) return 'A deleted account can’t be brought back';
  if (accountInUse(c.replica.entities.values(), id)) return 'The account has transactions';
  c.replica.write(id, { isTombstone: true });
  if (c.live(transferPayeeId(id))) c.replica.write(transferPayeeId(id), { isTombstone: true });
}

/** A live entity of `type`, or undefined. */
export const liveAs = (c: Ctx, id: string, type: string) => {
  const e = c.live(id);
  return e?.entityType === type ? e : undefined;
};

/** A category's live month rows: desktop can't load a row whose category is gone, so they go with it. */
const rowsOf = (c: Ctx, categoryId: string) =>
  liveOf(c, 'monthlyCategoryBudget')
    .filter((e) => e.categoryId === categoryId)
    .map((e) => e.entityId);
export const removeCategory = (c: Ctx, id: string) => {
  for (const k of [id, ...rowsOf(c, id)]) c.replica.write(k, { isTombstone: true });
};
/** A payee's import rules (desktop's renameConditions), or every payee's for null. */
export const payeeRulesOf = (c: Ctx, payeeId: string | null) =>
  liveOf(c, 'payeeStringCondition').filter((e) => payeeId === null || e.parentPayeeId === payeeId);

/** Whether a line of a split, entered or scheduled, has the payee. */
export const payeeUsedBySplit = (c: Ctx, payeeId: string) =>
  [...liveOf(c, 'transaction'), ...liveOf(c, 'scheduledTransaction')].some(
    (t) =>
      Array.isArray(t.subTransactions) &&
      (t.subTransactions as Entity[]).some((s) => !s.isTombstone && s.payeeId === payeeId),
  );

/** Combines a payee into another as desktop does: its transactions, entered and scheduled, its rules and its locations go to the one kept. */
export function combinePayee(c: Ctx, id: string, into: string | null): string | undefined {
  if (!into) return 'A combined payee can’t be brought back';
  if (c.live(into)?.entityType !== 'payee') return 'Payee not found in the budget';
  if (payeeUsedBySplit(c, id)) return 'A split uses the payee';
  for (const t of [...liveOf(c, 'transaction'), ...liveOf(c, 'scheduledTransaction')])
    if (t.payeeId === id) c.replica.write(t.entityId, { payeeId: into });
  for (const r of payeeRulesOf(c, id)) c.replica.write(r.entityId, { parentPayeeId: into });
  // Its locations go with it, as mergePayee gives each `parentPayee` the payee kept.
  for (const l of liveOf(c, 'location'))
    if (l.parentPayeeId === id) c.replica.write(l.entityId, { parentPayeeId: into });
  c.replica.write(id, { isTombstone: true });
}

export const subCategoriesOf = (c: Ctx, masterId: string) =>
  liveOf(c, 'category')
    .filter((e) => e.masterCategoryId === masterId)
    .sort((a, b) => indexOf(a) - indexOf(b));

/**
 * Desktop's master list in order: the budget's master categories and the built-in ones it keeps without an entity.
 * `special` are the ones a new master category goes after.
 */
export function masterList(c: Ctx): { id: string | null; index: number; special: boolean }[] {
  // Income and the internal one held as entities are the built-in ones already listed.
  const masters = liveOf(c, 'masterCategory')
    .filter((m) => !isBuiltInMaster(m.entityId))
    .map((m) => ({ id: m.entityId as string | null, index: indexOf(m), special: m.entityId === HIDDEN_MASTER }));
  const builtIn = BUILT_IN_MASTER_INDEXES.map((index) => ({ id: null, index, special: true }));
  return [...builtIn, ...masters].sort((a, b) => a.index - b.index);
}

/**
 * Where desktop puts a master category at `at` in `list` (masterList, without the one being placed), and the budget's
 * own ones it renumbers to make room there. The built-in ones it renumbers too are only in its memory: it makes them
 * afresh, at their own indexes, each time it opens the budget. Null when there is no room to make.
 */
export function placeMaster(
  list: ReturnType<typeof masterList>,
  at: number,
): { index: number; moved: { id: string; from: number; to: number }[] } | null {
  const between = (indexes: readonly number[]) =>
    sortableIndexBetween(at > 0 ? indexes[at - 1] : null, indexes[at] ?? null);
  const now = list.map((m) => m.index);
  const index = between(now);
  if (index !== null) return { index, moved: [] };
  const roomy = at > 0 ? makeRoom(now, at - 1) : null;
  const made = roomy && between(roomy);
  if (!roomy || made === null) return null;
  return {
    index: made,
    moved: list.flatMap((m, i) =>
      m.id !== null && roomy[i] !== m.index ? [{ id: m.id, from: m.index, to: roomy[i] }] : [],
    ),
  };
}

/** A category added as desktop's Add Category does: at the end of its master category. */
export function addCategory(c: Ctx, id: string, d: CategoryDraft | null): string | undefined {
  if (!d) {
    if (c.live(id)) removeCategory(c, id);
    return;
  }
  if (c.replica.entities.has(id)) return;
  if (!liveAs(c, d.masterId, 'masterCategory') || isBuiltInMaster(d.masterId)) return 'Group not found in the budget';
  const sortableIndex = atEnd(subCategoriesOf(c, d.masterId));
  if (sortableIndex === null) return 'Desktop would renumber the categories to make room';
  c.replica.write(id, {
    entityType: 'category',
    name: d.name.trim(),
    type: 'OUTFLOW',
    masterCategoryId: d.masterId,
    sortableIndex,
    isTombstone: false,
  });
}

/** A master category added as desktop's Add Master Category does: before the first of the budget's own. */
export function addMaster(c: Ctx, id: string, d: { name: string } | null): string | undefined {
  if (!d) {
    if (!c.live(id)) return;
    if (subCategoriesOf(c, id).length) return 'The group has categories now';
    return void c.replica.write(id, { isTombstone: true });
  }
  if (c.replica.entities.has(id)) return;
  const list = masterList(c);
  const at = list.findIndex((m) => !m.special);
  const place = placeMaster(list, at < 0 ? list.length : at);
  if (!place) return 'There is no room for another group';
  for (const m of place.moved) c.replica.write(m.id, { sortableIndex: m.to });
  c.replica.write(id, {
    entityType: 'masterCategory',
    name: d.name.trim(),
    type: 'OUTFLOW',
    deleteable: true,
    expanded: true,
    sortableIndex: place.index,
    isTombstone: false,
  });
}

export const sameAmount = (a: number, b: number, c: Ctx) => c.round(a) === c.round(b);

/**
 * Why `f` can't be a budget's formats, or null. Desktop cannot open a budget whose currencyLocale or dateLocale isn't one
 * of its own cultures ("Unrecognized Currency Locale"), and offers a currency format only
 * among its currency's cultures.
 */
export function formatsProblem(f: Pick<BudgetFormats, 'currencyLocale' | 'dateLocale'>): string | null {
  const money = desktopCulture(f.currencyLocale);
  if (!money || !culturesOfCurrency(money.iso).length) return `YNAB4 has no currency format ${f.currencyLocale}`;
  if (!desktopCulture(f.dateLocale)) return `YNAB4 has no date format ${f.dateLocale}`;
  return null;
}

/**
 * A GUID made from a seed, so the same seed always gives the same id. Shaped like the version 4 GUIDs desktop
 * writes.
 */
export function idFromSeed(seed: string): string {
  // cyrb128: four 32-bit words from the seed. Not for secrecy, only to spread the seed over 128 bits.
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const hex = [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89AB'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`.toUpperCase();
}

/** A payee as desktop makes one, which fills in the category it was first used with. */
export const newPayee = (name: string, categoryId: string | null) => ({
  entityType: 'payee',
  name,
  enabled: !RESERVED_IMPORT_PAYEES.has(name),
  autoFillCategoryId: categoryId === SPLIT ? null : categoryId,
  autoFillAmount: 0,
  autoFillMemo: null,
  targetAccountId: null,
  isTombstone: false,
});

/** The fields' view of `replica`, for the step named `seed`: a payee the step creates is named from the seed, never at random. */
export function context(replica: Editing, seed = ''): Ctx {
  const live = (id: string) => {
    const e = replica.entities.get(id);
    return e && !e.isTombstone ? e : undefined;
  };
  const meta = [...replica.entities.values()].find((e) => e.entityType === 'budgetMetaData' && !e.isTombstone);
  const digits = decimalDigits(String(meta?.currencyLocale ?? 'en_US'));
  let byName: Map<string, string> | null = null;
  return {
    replica,
    live,
    seed,
    round: (n) => roundAmount(n, digits),
    payee(p, categoryId) {
      if (p?.id && live(p.id)?.entityType === 'payee') return p.id;
      const name = p?.name.trim();
      if (!name) return null;
      byName ??= new Map(
        [...replica.entities.values()]
          .filter((e) => e.entityType === 'payee' && !e.isTombstone)
          .map((e) => [text(e.name).toLowerCase(), e.entityId]),
      );
      const known = byName.get(name.toLowerCase());
      if (known) return known;
      // A payee deleted on desktop is never brought back, even when its id was made from the same seed: the next id
      // from the seed is taken instead. The same budget and step always give the same ids, on the screens and in the upload.
      let n = 0;
      let id = idFromSeed(seed);
      while (replica.entities.has(id)) id = idFromSeed(`${seed}#${++n}`);
      byName.set(name.toLowerCase(), id);
      replica.write(id, newPayee(name, categoryId));
      return id;
    },
  };
}
