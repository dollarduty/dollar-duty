// Importing a bank's transactions into an account as YNAB 4 desktop's Import Transactions does:
// those already imported are left out, the rest go in for review, renamed by the
// payees' import rules, and each one matched to one already entered by hand when desktop would match them.
// The file is read in src/engine/core/import-file.ts.
//
// Transfers as desktop makes them: a payee naming
// another account of the budget ("Transfer : Name", spaces and case aside) makes a transfer, its other side waiting for
// review in that account (imported, uncleared); when that account already has an import of the opposite amount near the
// date, the other side is matched with it. A payee naming
// this account, or no account, becomes "Transfer (Name)". A transfer entered by hand can be matched, as desktop matches
// it; unmatching one is left to desktop. Splits are still never matched, and a QIF split line naming an
// account ("[Name]") is no transfer, as desktop's QIF import reads it as a category's name.
import type { Entity } from '../../sync';
import { type BankTx, type Ctx, type Line, payeeFill, type PayeeModes } from '../model';
import {
  DEFERRED_INCOME,
  HIDDEN_MASTER,
  IMMEDIATE_INCOME,
  isTransferPayee,
  SPLIT,
  STARTING_BALANCE_PAYEE,
} from '../../core/schema';
import { type MatchCandidate, matchInAccount, matchOtherSide } from '../../core/import-match';
import {
  idFromSeed,
  isMatched,
  isSplitLineTransfer,
  splitHasTransfer,
  text,
  transaction,
  transferPayee,
} from './records';

/** A transaction of the file as the screens import it: its payee and memo as chosen (swapped or not), its date read. */
export interface ImportRow {
  /** yyyy-mm-dd */
  date: string;
  amount: number;
  payee: string;
  memo: string | null;
  checkNumber: string | null;
  /** The category a QIF or CSV file names ("Master:Sub"). */
  category: string | null;
  lines: { category: string | null; memo: string | null; amount: number }[] | null;
  /** The bank's own id (OFX). */
  fitId: string | null;
  /** Desktop's id of an imported transaction: "YNAB:<amount>:<date>:<n>". */
  ynabId: string;
}

/** What the screens import into one account. */
export interface ImportPlan {
  accountId: string;
  rows: ImportRow[];
  /** An OFX or QFX file: desktop also matches imports that came without an id. */
  ofx: boolean;
  /** Import the transactions dated before the account's first, and take them out of its starting balance. */
  includeBeforeStart: boolean;
  /**
   * Pulled from the bank (src/engine/bank), each row's FITID the bank's own id ("SimpleFIN:<id>"): a row is left out
   * when a transaction of the account has its FITID, and one whose YNABID another bank transaction has takes the next
   * free number instead (see bankRows).
   */
  fromBank?: boolean;
}

/** The FITID a bank pull gives its rows: the bank's id, marked so a file's own ids are never taken for one. */
export const BANK_FITID = 'SimpleFIN:';

/**
 * A bank pull's rows as a repeat pull needs them. The YNABIDs number same-amount, same-day rows within one pull, so a
 * second such charge seen only on a later pull can come out with the number the first one already took; then it takes
 * the next free number. A row whose YNABID a transaction from a file or desktop already has (no bank id of ours) stays
 * as it is, to be left out as desktop leaves it out. `own` is the account's live transactions.
 */
function bankRows(rows: readonly ImportRow[], own: readonly Entity[]): ImportRow[] {
  const byYnabId = new Map(own.filter((e) => text(e.YNABID)).map((e) => [text(e.YNABID), e]));
  const pulled = new Set(own.map((e) => text(e.FITID)).filter((f) => f.startsWith(BANK_FITID)));
  // Rows pulled before are left out by their bank id, so their numbers are free for the new ones.
  const used = new Set<string>([
    ...byYnabId.keys(),
    ...rows.filter((r) => !(r.fitId && pulled.has(r.fitId))).map((r) => r.ynabId),
  ]);
  return rows.map((row) => {
    const clash = byYnabId.get(row.ynabId);
    if (
      !row.fitId?.startsWith(BANK_FITID) ||
      pulled.has(row.fitId) ||
      !clash ||
      !text(clash.FITID).startsWith(BANK_FITID)
    )
      return row;
    const stem = row.ynabId.slice(0, row.ynabId.lastIndexOf(':') + 1);
    let n = 1;
    while (used.has(`${stem}${n}`)) n++;
    used.add(`${stem}${n}`);
    return { ...row, ynabId: `${stem}${n}` };
  });
}

export type Outcome =
  /** Imported before: left out (by its YNABID, or by its bank id, which then takes the YNABID). */
  | { kind: 'already'; existingId: string; takesYnabId: boolean }
  /** Dated before the account's first transaction, and not included. */
  | { kind: 'before-start' }
  | { kind: 'new'; id: string; tx: BankTx }
  /** New, and matched to the transaction `userId` entered by hand. */
  | { kind: 'matched'; id: string; tx: BankTx; userId: string }
  /** New, a transfer to the account `to`, its other side made there. */
  | { kind: 'transfer'; id: string; tx: BankTx; to: string }
  /** New, a transfer to `to`, its other side matched with `mergedWith`, already imported there. */
  | { kind: 'transfer-merged'; id: string; tx: BankTx; to: string; mergedWith: string };

export interface Planned {
  rows: { row: ImportRow; outcome: Outcome }[];
  /** The account's Starting Balance, changed to take out what was imported before it; null when it isn't. */
  startingBalance: { id: string; amount: number; date: string; was: { amount: number; date: string } } | null;
  /** Whether the account has a Starting Balance that transactions before it can come out of. */
  canIncludeBeforeStart: boolean;
}

/** "Transfer : Name", spaces aside. */
const transferTarget = (payee: string) =>
  payee.replace(/ /g, '').toLowerCase().startsWith('transfer:') ? payee.slice(payee.indexOf(':') + 1).trim() : null;

const days = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/** A live transaction's source as desktop reads it: none is entered by hand. */
const sourceOf = (e: Entity) => (e.source === 'Imported' || e.source === 'ImportedIphone' ? e.source : 'UserEntered');

/**
 * A category of the budget by the name a file gives it: "Master:Sub", as desktop's
 * export writes it, a colon in the category's own name written as "-". Income goes by desktop's names for it. Null
 * when the budget has no such category; a hidden one is never picked.
 */
export function categoryByName(c: Ctx, name: string): string | null {
  const at = name.indexOf(':');
  if (at < 0) return null;
  const master = name.slice(0, at).trim().toLowerCase();
  const sub = name
    .slice(at + 1)
    .trim()
    .replace(/\s*:\s*/g, '-')
    .toLowerCase();
  if (master === 'income')
    return sub === 'available this month' ? IMMEDIATE_INCOME : sub === 'available next month' ? DEFERRED_INCOME : null;
  for (const e of c.replica.entities.values()) {
    if (e.entityType !== 'category' || e.isTombstone || e.masterCategoryId === HIDDEN_MASTER) continue;
    if (text(e.name).toLowerCase() !== sub) continue;
    const m = c.live(String(e.masterCategoryId));
    if (m && text(m.name).toLowerCase() === master) return e.entityId;
  }
  return null;
}

/** The split's own category name in a file: no category of its own. */
const isSplitName = (name: string) => /^(__internal__\s*:\s*)?split\b/i.test(name.trim());

/**
 * An enabled payee of the transaction's name, else the first enabled payee (by
 * name) whose import rules match it, renames it and fills in its category when it has none. Transfer payees are left
 * out: renaming to one would make a transfer, which an import doesn't. `modes` is how payees fill in their category.
 */
function applyRules(
  c: Ctx,
  payee: string,
  accountOnBudget: boolean,
  modes: PayeeModes,
): { payee: { id: string | null; name: string } | null; categoryId: string | null } {
  if (!payee) return { payee: null, categoryId: null };
  const payees = [...c.replica.entities.values()].filter(
    (e) => e.entityType === 'payee' && !e.isTombstone && e.enabled !== false && !isTransferPayee(e.entityId),
  );
  const wanted = payee.toLowerCase();
  const fill = (p: Entity) => {
    const live = (id: string) =>
      id === IMMEDIATE_INCOME || id === DEFERRED_INCOME || c.live(id)?.entityType === 'category';
    // One the person set to always be used is passed over while hidden, as the screens pass it over.
    const { categoryId: cat } = payeeFill(
      modes[p.entityId],
      (p.autoFillCategoryId as string | null | undefined) ?? null,
      (id) => live(id) && c.live(id)?.masterCategoryId !== HIDDEN_MASTER,
    );
    const ok = accountOnBudget && cat && cat !== SPLIT && live(cat);
    return { payee: { id: p.entityId, name: text(p.name) }, categoryId: ok ? cat : null };
  };
  const exact = payees.find((p) => text(p.name).toLowerCase() === wanted);
  if (exact) return fill(exact);
  if (transferTarget(payee) === null) {
    const rules = [...c.replica.entities.values()].filter(
      (e) => e.entityType === 'payeeStringCondition' && !e.isTombstone,
    );
    const sorted = payees.sort((a, b) => text(a.name).toLowerCase().localeCompare(text(b.name).toLowerCase()));
    for (const p of sorted)
      if (rules.some((r) => r.parentPayeeId === p.entityId && ruleMatches(r, payee))) return fill(p);
  }
  return { payee: { id: null, name: payee }, categoryId: null };
}

/**
 * The account a "Transfer : Name" payee names (by name, ignoring case; closed
 * accounts included, as desktop's account list holds them), or null when it names this account or none.
 */
function transferAccount(c: Ctx, accountId: string, name: string): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted || text(c.live(accountId)?.accountName).toLowerCase() === wanted) return null;
  for (const e of c.replica.entities.values())
    if (
      e.entityType === 'account' &&
      !e.isTombstone &&
      e.entityId !== accountId &&
      text(e.accountName).toLowerCase() === wanted
    )
      return e.entityId;
  return null;
}

/** The transaction desktop assembles from a row of the file. */
function bankTx(c: Ctx, accountId: string, row: ImportRow, modes: PayeeModes): BankTx {
  const onBudget = c.live(accountId)?.onBudget !== false;
  let payee = row.payee.trim();
  // A payee naming another account makes a transfer to it; naming this account or none, it is named so it can't be one.
  const target = transferTarget(payee);
  const to = target === null || row.lines?.length ? null : transferAccount(c, accountId, target);
  if (target !== null && !to) payee = `Transfer (${target})`;
  let memo = row.memo?.trim() || null;
  // A category the budget doesn't have goes at the front of the memo.
  const resolve = (name: string | null, memoOf: string | null): { categoryId: string | null; memo: string | null } => {
    if (!onBudget || !name?.trim() || isSplitName(name)) return { categoryId: null, memo: memoOf };
    const found = categoryByName(c, name.trim());
    return found ? { categoryId: found, memo: memoOf } : { categoryId: null, memo: `${name.trim()} - ${memoOf ?? ''}` };
  };
  let lines: Line[] | null = null;
  let categoryId: string | null = null;
  if (row.lines?.length) {
    lines = row.lines.map((l) => {
      const r = resolve(l.category, l.memo?.trim() || null);
      return { id: null, categoryId: r.categoryId, amount: c.round(l.amount), memo: r.memo ?? '' };
    });
    categoryId = SPLIT;
  } else {
    const r = resolve(row.category, memo);
    categoryId = r.categoryId;
    memo = r.memo;
  }
  if (to) {
    // The category stays only on the budget side of money leaving the budget, as the register's transfers keep it.
    const keeps = onBudget && c.live(to)?.onBudget === false;
    const r = resolve(row.category, memo);
    return {
      accountId,
      date: row.date,
      amount: c.round(row.amount),
      payee: null,
      categoryId: keeps ? r.categoryId : null,
      memo: r.memo,
      checkNumber: row.checkNumber?.trim() || null,
      importedPayee: payee || null,
      ynabId: row.ynabId,
      fitId: row.fitId,
      lines: null,
      transfer: { accountId: to, partnerId: '' },
    };
  }
  const ruled = applyRules(c, payee, onBudget, modes);
  return {
    accountId,
    date: row.date,
    amount: lines ? c.round(lines.reduce((s, l) => s + l.amount, 0)) : c.round(row.amount),
    payee: ruled.payee,
    categoryId: categoryId ?? ruled.categoryId,
    memo,
    checkNumber: row.checkNumber?.trim() || null,
    importedPayee: payee || null,
    ynabId: row.ynabId,
    fitId: row.fitId,
    lines,
  };
}

/** Each account's transactions as matching reads them, worked out once however many rows there are. */
function candidatesByAccount(c: Ctx): (accountId: string) => readonly MatchCandidate[] {
  const byAccount = new Map<string, MatchCandidate[]>();
  return (accountId) => {
    const known = byAccount.get(accountId);
    if (known) return known;
    const found: MatchCandidate[] = [];
    for (const e of c.replica.entities.values())
      if (e.entityType === 'transaction' && !e.isTombstone && e.accountId === accountId) found.push(candidate(c, e));
    byAccount.set(accountId, found);
    return found;
  };
}

function candidate(c: Ctx, e: Entity): MatchCandidate {
  const source = sourceOf(e);
  const payee = e.payeeId ? c.live(String(e.payeeId)) : undefined;
  return {
    id: e.entityId,
    date: String(e.date),
    amount: c.round(Number(e.amount ?? 0)),
    payee: payee ? text(payee.name) : null,
    checkNumber: (e.checkNumber as string | null | undefined) ?? null,
    origin: source === 'UserEntered' ? 'hand' : source === 'ImportedIphone' ? 'phone' : 'bank',
    hasImportId: text(e.YNABID) !== '',
    hasBankId: text(e.FITID) !== '',
    isMatchedPair: isMatched(e),
    isSplit: e.categoryId === SPLIT,
    // A transfer that names no other side is broken: left alone too.
    isSplitTransferSide: isSplitLineTransfer(c, e) || Boolean(e.targetAccountId && !e.transferTransactionId),
    isTransfer: Boolean(e.transferTransactionId || e.targetAccountId),
    holdsTransfer: splitHasTransfer(e),
  };
}

/** The account's Starting Balance transaction. */
function startingBalanceOf(c: Ctx, accountId: string): Entity | undefined {
  return [...c.replica.entities.values()].find(
    (e) =>
      e.entityType === 'transaction' &&
      !e.isTombstone &&
      e.accountId === accountId &&
      text(c.live(String(e.payeeId ?? ''))?.name) === STARTING_BALANCE_PAYEE,
  );
}

/** What importing `plan` would do to the budget `c` holds, row by row, in the file's order. */
export function planImport(c: Ctx, plan: ImportPlan, modes: PayeeModes = {}): Planned {
  const account = c.live(plan.accountId);
  const own = [...c.replica.entities.values()].filter(
    (e) => e.entityType === 'transaction' && !e.isTombstone && e.accountId === plan.accountId,
  );
  // Its first transaction's date.
  const start = own.reduce<string | null>(
    (min, e) => (min === null || String(e.date) < min ? String(e.date) : min),
    null,
  );
  const opening = startingBalanceOf(c, plan.accountId);
  const include = plan.includeBeforeStart && Boolean(opening);
  const rows: Planned['rows'] = [];
  if (account?.entityType !== 'account') return { rows, startingBalance: null, canIncludeBeforeStart: false };
  const byYnabId = new Map(own.filter((e) => text(e.YNABID)).map((e) => [text(e.YNABID), e.entityId]));
  // A bank pull: the account's transactions by the bank's id, which a repeat pull is left out by first.
  const byBankId = plan.fromBank
    ? new Map(own.filter((e) => text(e.FITID).startsWith(BANK_FITID)).map((e) => [text(e.FITID), e.entityId]))
    : null;
  const taken = new Set<string>();
  const used = new Set<string>();
  const merged = new Set<string>();
  const candidates = candidatesByAccount(c);
  let before = 0;
  let earliest = start;
  for (const row of plan.fromBank ? bankRows(plan.rows, own) : plan.rows) {
    const pulled = row.fitId && byBankId?.get(row.fitId);
    if (pulled) {
      rows.push({ row, outcome: { kind: 'already', existingId: pulled, takesYnabId: false } });
      continue;
    }
    if (!include && start && row.date < start) {
      rows.push({ row, outcome: { kind: 'before-start' } });
      continue;
    }
    const existing = byYnabId.get(row.ynabId);
    if (existing) {
      rows.push({ row, outcome: { kind: 'already', existingId: existing, takesYnabId: false } });
      continue;
    }
    if (row.fitId) {
      // One imported with this bank id but no YNABID, of the amount, within 4 days.
      const prior = own.find((e) => !text(e.YNABID) && text(e.FITID) === row.fitId && !taken.has(e.entityId));
      if (
        prior &&
        c.round(Number(prior.amount ?? 0)) === c.round(row.amount) &&
        Math.abs(days(String(prior.date), row.date)) <= 4
      ) {
        taken.add(prior.entityId);
        byYnabId.set(row.ynabId, prior.entityId);
        rows.push({ row, outcome: { kind: 'already', existingId: prior.entityId, takesYnabId: true } });
        continue;
      }
    }
    // "Transaction/<YNABID>", "_0", "_1"… after it while that id is taken.
    const wanted = `Transaction/${row.ynabId}`;
    let id = wanted;
    for (let n = 0; c.replica.entities.has(id) || taken.has(id); n++) id = `${wanted}_${n}`;
    taken.add(id);
    byYnabId.set(row.ynabId, id);
    let tx = bankTx(c, plan.accountId, row, modes);
    if (start && row.date < start) before = c.round(before + tx.amount);
    if (earliest === null || row.date < earliest) earliest = row.date;
    if (tx.transfer) {
      // The other side's id is "<id>_T_<n>", the first n no entity has.
      let k = 0;
      while (c.replica.entities.has(`${id}_T_${k}`) || taken.has(`${id}_T_${k}`)) k++;
      taken.add(`${id}_T_${k}`);
      tx = { ...tx, transfer: { accountId: tx.transfer.accountId, partnerId: `${id}_T_${k}` } };
    }
    const wantedMatch = { date: tx.date, amount: tx.amount, payee: tx.payee?.name ?? '', checkNumber: tx.checkNumber };
    const userId = matchInAccount(wantedMatch, candidates(plan.accountId), { ofx: plan.ofx, used });
    if (userId) {
      used.add(userId);
      // A match keeps the hand-entered payee when it has one, and with it the hand-entered transfer or
      // none: the import's own transfer is never made. Its copy inside the pair is named so it can't be one.
      const user = c.live(userId);
      if (tx.transfer && user?.payeeId) {
        const name = text(c.live(tx.transfer.accountId)?.accountName);
        tx = { ...tx, transfer: null, payee: { id: null, name: `Transfer (${name})` } };
      }
      rows.push({ row, outcome: { kind: 'matched', id, tx, userId } });
    } else if (tx.transfer) {
      const to = tx.transfer.accountId;
      const mergedWith = matchOtherSide(wantedMatch, candidates(to), merged);
      if (mergedWith) {
        merged.add(mergedWith);
        rows.push({ row, outcome: { kind: 'transfer-merged', id, tx, to, mergedWith } });
      } else rows.push({ row, outcome: { kind: 'transfer', id, tx, to } });
    } else rows.push({ row, outcome: { kind: 'new', id, tx } });
  }
  // What was imported before the start comes out of the starting balance, now dated first.
  const startingBalance =
    include && opening && before !== 0 && earliest
      ? {
          id: opening.entityId,
          amount: c.round(Number(opening.amount ?? 0) - before),
          date: earliest,
          was: { amount: c.round(Number(opening.amount ?? 0)), date: String(opening.date) },
        }
      : null;
  return { rows, startingBalance, canIncludeBeforeStart: Boolean(opening) };
}

/** How many of each outcome, as desktop's import results count them. */
export function importCounts(p: Planned): { imported: number; matched: number; already: number; beforeStart: number } {
  const n = (k: Outcome['kind']) => p.rows.filter((r) => r.outcome.kind === k).length;
  return {
    imported: n('new') + n('matched') + n('transfer') + n('transfer-merged'),
    matched: n('matched'),
    already: n('already'),
    beforeStart: n('before-start'),
  };
}

/** The transfers an import makes, and how many of their other sides were matched with imports in each account. */
export function transferCounts(
  p: Planned,
  name: (accountId: string) => string,
): { transfers: number; merged: { accountId: string; name: string; count: number }[] } {
  const merged = new Map<string, number>();
  let transfers = 0;
  for (const { outcome: o } of p.rows) {
    if (o.kind === 'transfer' || o.kind === 'transfer-merged' || (o.kind === 'matched' && o.tx.transfer)) transfers++;
    if (o.kind === 'transfer-merged') merged.set(o.to, (merged.get(o.to) ?? 0) + 1);
  }
  return { transfers, merged: [...merged].map(([accountId, count]) => ({ accountId, name: name(accountId), count })) };
}

// Writing them ---------------------------------------------------------------------------------------------------------

/** The fields every transaction desktop writes carries, in a matched pair's copies. */
const COPIED = [
  'amount',
  'accountId',
  'checkNumber',
  'source',
  'targetAccountId',
  'transferTransactionId',
  'categoryId',
  'dateEnteredFromSchedule',
  'FITID',
  'accepted',
  'subTransactions',
  'cleared',
  'importedPayee',
  'flag',
  'memo',
  'date',
  'payeeId',
  'YNABID',
] as const;

/** The id of a transaction's copy inside a matched pair. */
export const matchedCopyId = (parentId: string, originalId: string) =>
  `MT/${parentId}/MatchedTransaction/${originalId}`;
/** The id of the transaction it is a copy of. */
export const originalOfCopy = (copyId: string) =>
  copyId.slice(copyId.lastIndexOf('MatchedTransaction/') + 'MatchedTransaction/'.length);

const copyOf = (e: Entity, parentId: string): Entity => {
  const copy: Entity = {
    entityId: matchedCopyId(parentId, e.entityId),
    entityType: 'matchedTransaction',
    parentTransactionIdIfMatched: parentId,
    isTombstone: false,
    isResolvedConflict: false,
    madeWithKnowledge: null,
  };
  for (const k of COPIED) copy[k] = e[k] ?? (k === 'accepted' ? true : null);
  return copy;
};

const CLEARED_ORDER = ['Uncleared', 'Cleared', 'Reconciled'];

/**
 * Writes an imported transaction as desktop's import does: accepted false (it waits for review), Cleared, its source
 * Imported, its YNABID, bank id and the payee the file named. Its payee is made when the budget has none of the name.
 */
export function writeImported(c: Ctx, id: string, tx: BankTx): string | undefined {
  const e = c.replica.entities.get(id);
  // Imported already (desktop imported the same file meanwhile): left as it is.
  if (e && !e.isTombstone) return undefined;
  if (c.live(tx.accountId)?.entityType !== 'account') return 'Account not found in the budget';
  const transfer = tx.transfer ?? null;
  if (transfer && (c.live(transfer.accountId)?.entityType !== 'account' || c.live(transfer.partnerId)))
    return 'Transfer account not found in the budget';
  const payeeId = transfer ? transferPayee(c, transfer.accountId) : c.payee(tx.payee, null);
  const subs = tx.lines?.map((l, i) => ({
    entityId: idFromSeed(`${id}/${i}`),
    entityType: 'subTransaction',
    parentTransactionId: id,
    amount: c.round(l.amount),
    categoryId: l.categoryId,
    memo: l.memo.trim() || null,
    targetAccountId: null,
    transferTransactionId: null,
    checkNumber: null,
    isTombstone: false,
    madeWithKnowledge: null,
  }));
  c.replica.write(id, {
    entityType: 'transaction',
    accountId: tx.accountId,
    date: tx.date,
    amount: subs ? c.round(subs.reduce((s, l) => s + l.amount, 0)) : c.round(tx.amount),
    payeeId,
    categoryId: tx.categoryId,
    memo: tx.memo,
    cleared: 'Cleared',
    accepted: false,
    flag: null,
    checkNumber: tx.checkNumber,
    source: 'Imported',
    importedPayee: tx.importedPayee,
    YNABID: tx.ynabId,
    FITID: tx.fitId,
    targetAccountId: transfer?.accountId ?? null,
    transferTransactionId: transfer?.partnerId ?? null,
    subTransactions: subs ?? null,
    matchedTransactions: null,
    parentTransactionIdIfMatched: null,
    dateEnteredFromSchedule: null,
    isTombstone: false,
  });
  // The other side takes the amount turned round, the
  // date and memo, and waits for review, imported and uncleared. It has no ids of its own and no category.
  if (transfer)
    c.replica.write(transfer.partnerId, {
      entityType: 'transaction',
      accountId: transfer.accountId,
      date: tx.date,
      amount: c.round(-tx.amount),
      payeeId: transferPayee(c, tx.accountId),
      categoryId: null,
      memo: tx.memo,
      cleared: 'Uncleared',
      accepted: false,
      flag: null,
      checkNumber: null,
      source: 'Imported',
      importedPayee: null,
      YNABID: null,
      FITID: null,
      targetAccountId: tx.accountId,
      transferTransactionId: id,
      subTransactions: null,
      matchedTransactions: null,
      parentTransactionIdIfMatched: null,
      dateEnteredFromSchedule: null,
      isTombstone: false,
    });
  // A check number above 0 becomes the account's last.
  const n = Number.parseInt(tx.checkNumber ?? '', 10);
  if (n > 0) c.replica.write(tx.accountId, { lastEnteredCheckNumber: n });
  return undefined;
}

/**
 * The import `bankId` and `userId`, entered by hand, become one transaction under the import's
 * id. It keeps the hand-entered date, payee, category, memo, flag and check number, and the import's amount, ids and
 * imported payee; it is the more cleared of the two, and waits for review. Copies of both ride inside it, and the
 * hand-entered one is deleted. A transfer goes with the payee kept (the hand-entered one's, else the import's): its
 * other side then points at the pair and takes its date and memo. Nothing is matched when
 * either has changed so that desktop wouldn't match them.
 */
export function writeMatch(c: Ctx, bankId: string, userId: string): undefined {
  const bank = transaction(c, bankId);
  const user = transaction(c, userId);
  if (!bank || !user || bankId === userId || isMatched(bank) || isMatched(user)) return undefined;
  if (bank.accountId !== user.accountId || c.round(Number(bank.amount ?? 0)) !== c.round(Number(user.amount ?? 0)))
    return undefined;
  if (
    user.categoryId === SPLIT ||
    bank.categoryId === SPLIT ||
    isSplitLineTransfer(c, user) ||
    isSplitLineTransfer(c, bank)
  )
    return undefined;
  const side = user.payeeId ? user : bank;
  const bankCopy = copyOf(bank, bankId);
  const userCopy = copyOf(user, bankId);
  const rank = (s: unknown) => Math.max(0, CLEARED_ORDER.indexOf(String(s ?? 'Uncleared')));
  c.replica.write(bankId, {
    accepted: false,
    categoryId: (user.categoryId as string | null | undefined) ?? null,
    flag: (user.flag as string | null | undefined) ?? null,
    date: user.date,
    cleared: CLEARED_ORDER[Math.max(rank(bank.cleared), rank(user.cleared))],
    checkNumber: text(user.checkNumber) ? user.checkNumber : ((bank.checkNumber as string | null | undefined) ?? null),
    payeeId: user.payeeId ? user.payeeId : ((bank.payeeId as string | null | undefined) ?? null),
    memo: (user.memo as string | null | undefined) ?? null,
    targetAccountId: (side.targetAccountId as string | null | undefined) ?? null,
    transferTransactionId: (side.transferTransactionId as string | null | undefined) ?? null,
    subTransactions: null,
    matchedTransactions: [bankCopy, userCopy],
  });
  c.replica.write(userId, { isTombstone: true });
  pointOtherSide(c, bankId);
  return undefined;
}

/** The other side of transaction `id`'s transfer points back at it and has its date and memo. */
function pointOtherSide(c: Ctx, id: string) {
  const e = transaction(c, id);
  const other = e?.transferTransactionId ? transaction(c, String(e.transferTransactionId)) : undefined;
  if (!e || !other) return;
  const want: Partial<Entity> = {
    transferTransactionId: id,
    date: e.date,
    memo: (e.memo as string | null | undefined) ?? null,
  };
  const patch = Object.fromEntries(Object.entries(want).filter(([k, v]) => (other[k] ?? null) !== v));
  if (Object.keys(patch).length) c.replica.write(other.entityId, patch);
}

/** The copies inside a matched pair: the import's (under its own id) and the one entered by hand. */
export function matchedCopies(e: Entity): { bank: Entity; user: Entity } | null {
  const copies = ((e.matchedTransactions as Entity[] | null | undefined) ?? []).filter((m) => !m.isTombstone);
  if (copies.length !== 2) return null;
  const bank = copies.find((m) => originalOfCopy(m.entityId) === e.entityId);
  const user = copies.find((m) => m !== bank);
  return bank && user ? { bank, user } : null;
}

/** Whether a matched pair is one Dollar Duty unmatches: neither copy is a split or a transfer. */
export function canUnmatch(e: Entity): boolean {
  const pair = matchedCopies(e);
  if (!pair) return false;
  return [pair.bank, pair.user, e].every(
    (m) =>
      m.categoryId !== SPLIT &&
      !m.transferTransactionId &&
      !m.targetAccountId &&
      !(Array.isArray(m.subTransactions) && m.subTransactions.length),
  );
}

/**
 * Whether a matched pair can be taken apart again: no split in it. Unlike canUnmatch, a transfer can, which only an
 * Undo of the import that matched it asks for.
 */
function canRestore(e: Entity): boolean {
  const pair = matchedCopies(e);
  return (
    Boolean(pair) &&
    [pair?.bank, pair?.user, e].every(
      (m) => m && m.categoryId !== SPLIT && !(Array.isArray(m.subTransactions) && m.subTransactions.length),
    )
  );
}

/**
 * The pair `id` becomes the import again, as it came (waiting for review), and the one entered
 * by hand comes back under its own id, as it was but in the pair's category. Returns why it can't, if it can't.
 */
export function writeUnmatch(c: Ctx, id: string): string | undefined {
  const e = transaction(c, id);
  if (!e) return undefined;
  if (!isMatched(e)) return undefined;
  if (!canRestore(e)) return 'Unmatch this in YNAB4 on your computer';
  // biome-ignore lint/style/noNonNullAssertion: canUnmatch found the pair
  const { bank, user } = matchedCopies(e)!;
  const category = (e.categoryId as string | null | undefined) ?? null;
  const restore = (from: Entity): Partial<Entity> => {
    const out: Partial<Entity> = {};
    for (const k of COPIED) out[k] = from[k] ?? null;
    return out;
  };
  c.replica.write(id, { ...restore(bank), matchedTransactions: [] });
  const userId = originalOfCopy(user.entityId);
  // Brought back only when nothing live has its id.
  if (!c.live(userId)) {
    c.replica.write(userId, {
      entityType: 'transaction',
      ...restore(user),
      categoryId: category,
      subTransactions: null,
      isTombstone: false,
    });
    pointOtherSide(c, userId);
  }
  pointOtherSide(c, id);
  return undefined;
}

/** The rule's operand against `input`, ignoring case; a blank operand matches nothing. */
export function ruleMatches(rule: Entity | { operator: unknown; operand: unknown }, input: string): boolean {
  if (!text(rule.operand).trim()) return false;
  const operand = text(rule.operand).toLowerCase();
  const s = input.toLowerCase();
  switch (rule.operator) {
    case 'Contains':
      return s.includes(operand);
    case 'Starts with':
      return s.startsWith(operand);
    case 'Ends with':
      return s.endsWith(operand);
    case 'Is':
      return s === operand;
    default:
      return false;
  }
}
