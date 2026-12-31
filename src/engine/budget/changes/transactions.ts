// Changes to transactions, as desktop's register makes them: adding, editing, deleting and approving one, the actions on
// those selected, Move to account, Duplicate, and turning one into a schedule.
import { DEFERRED_INCOME, IMMEDIATE_INCOME, SPLIT, transferPartnerId } from '../../core/schema';
import { nextOccurrence } from '../../core/schedule';
import type { Entity } from '../../sync';
import { type Handlers, isDate, noted, unchanged, type Work } from './changing';
import { FIELDS } from './fields';
import {
  approvalFacts,
  checkLines,
  draftOf,
  isMatched,
  isSplitLineTransfer,
  scheduled,
  splitHasTransfer,
  transaction,
  transferTakesCategory,
} from './records';
import type { Ctx, Done, Draft, Fact, Field, Line, ScheduleDraft, Values } from '../model';
import { withOwn } from './line-payees';
import { creates } from './log';
import { scheduleFacts } from './scheduling';

export interface TransactionChanges {
  add: { add: Draft };
  /**
   * Only the fields given change, and only where they differ; a transfer keeps its payee, and has a
   * category only in or out of the budget, kept on the budget's side whichever side is edited. Its account
   * changes only with `moveTo`, as the `moveTo` change moves it, in the same act (one Undo).
   */
  edit: { edit: string; set: Partial<Draft>; moveTo?: string };
  remove: { remove: string };
  /** Desktop's Approve: a transaction the scheduler or an import entered, reviewed and kept. Reject is `remove`. */
  approve: { approve: string };
  /**
   * Desktop's register actions on the transactions selected, as one change undone at once (Register's bulk
   * modification): Mark as Cleared or Uncleared (setClear: reconciled ones are left), Categorize As (bulkCategorize:
   * splits and transfers are left, but for the budget's side of one in or out of the budget), a flag (setFlagForSelectedItems) and Approve (approveSelectedTransactions).
   */
  selection: { selection: string[]; set: Selected };
  /** The web's Duplicate: a copy of each, dated `today` and uncleared, its flag kept, a check number not (a split's lines and a transfer's other account come with it). One change, undone at once. */
  duplicate: { duplicate: string[]; today: string };
  /**
   * Make recurring: a new Monthly schedule like the transaction, its next date the first after `today`. With `move`,
   * Move to scheduler: a schedule that happens Once on the transaction's date, and the transaction deleted.
   */
  toSchedule: { toSchedule: string; move: boolean; today: string };
  /**
   * Desktop's Move to account, for transactions or scheduled ones: none move when one is a
   * transfer to or from that account, and only one reconciled one moves at a time, cleared now (the screens ask first).
   * A transfer's other side follows; categories stay as they are, as desktop's do.
   */
  moveTo: { moveTo: string; ids: string[] };
}

/** What a selection action sets. */
export type Selected =
  | { cleared: boolean }
  | { categoryId: string | null }
  | { flag: string | null }
  | { approved: true }
  | { memo: string };

/** Approving a matched import keeps the pair as one. */
function matchApproval(c: Ctx, id: string): Fact[] {
  // biome-ignore lint/style/noNonNullAssertion: called for a live matched transaction
  const copies = FIELDS.matchedCopies.read(c, id)!;
  return [
    { key: id, field: 'accepted', before: false, after: true },
    { key: id, field: 'matchedCopies', before: copies, after: [] },
  ];
}

/**
 * The category picked for a transfer in or out of the budget, as a fact of its budget side. From the other side, which
 * shows none, no category isn't a choice to clear it.
 */
function transferCategory(c: Ctx, e: Entity, after: string | null | undefined): Fact[] {
  if (after === undefined || !draftOf(c, e).transferAccountId) return [];
  const here = transferTakesCategory(c, e);
  const side = here ? e : after === null ? undefined : transaction(c, String(e.transferTransactionId));
  if (!side || !transferTakesCategory(c, side)) return [];
  const before = FIELDS.categoryId.read(c, side.entityId) ?? null;
  return before === after ? [] : [{ key: side.entityId, field: 'categoryId', before, after }];
}

const total = (c: Ctx, lines: Line[]) => c.round(lines.reduce((sum, l) => sum + l.amount, 0));

/** "transaction: Corner Shop", so a payee's name doesn't read as the thing changed; a transfer names itself. */
function named({ c, name }: Work, e: Entity): string {
  const payee = name(String(e.payeeId ?? ''), '');
  return !payee ? 'transaction' : draftOf(c, e).transferAccountId ? payee : `transaction: ${payee}`;
}

/** Desktop's Move to account: the facts that move these to `to`, or why none move. */
function moving(
  { c, account }: Work,
  moveTo: string,
  ids: string[],
): { facts: Fact[]; count: number; schedules: number } | { refused: Done | null } {
  const to = account(moveTo);
  if (!to) return { refused: null };
  const facts: Fact[] = [];
  let reconciled = 0;
  let schedules = 0;
  for (const id of new Set(ids)) {
    const e = transaction(c, id) ?? scheduled(c, id);
    if (!e) continue;
    const isSchedule = e.entityType === 'scheduledTransaction';
    // A transfer can't come from the account it goes to.
    if (e.targetAccountId === to) return { refused: 'transfer-into-account' };
    // A split with a transfer line, or a transfer into one, is moved in YNAB 4: its other side is a line, not a transaction.
    if (e.categoryId === SPLIT && splitHasTransfer(e))
      return { refused: isSchedule ? 'schedule-on-desktop' : 'split-on-desktop' };
    const partner =
      !isSchedule && e.transferTransactionId ? transaction(c, String(e.transferTransactionId)) : undefined;
    if (!isSchedule && e.transferTransactionId && partner?.transferTransactionId !== id)
      return { refused: 'split-line-side' };
    // Both sides moved would leave a transfer from the account to itself.
    if (partner && ids.includes(partner.entityId)) return { refused: 'transfer-into-account' };
    if (String(e.accountId) === to) continue;
    facts.push({ key: id, field: 'accountId', before: String(e.accountId), after: to });
    if (isSchedule) schedules++;
    // doMoveToAccount: a reconciled one is only cleared once it is in another account.
    else if (e.cleared === 'Reconciled') {
      reconciled++;
      facts.push({ key: id, field: 'reconciled', before: true, after: false });
    }
  }
  if (reconciled > 1) return { refused: 'reconciled-one-at-a-time' };
  return { facts, count: facts.filter((f) => f.field === 'accountId').length, schedules };
}

export const transactionChanges: Handlers<TransactionChanges> = {
  add({ c, name, money, ids, account }, change) {
    const d = change.add;
    const to = d.transferAccountId === d.accountId ? null : account(d.transferAccountId);
    if (!account(d.accountId) || !isDate(d.date) || !Number.isFinite(d.amount) || (d.transferAccountId && !to))
      return unchanged();
    const payee = to || !d.payee?.name.trim() ? null : { id: d.payee.id, name: d.payee.name.trim() };
    // A split is never a transfer itself: money goes to another account from one of its lines.
    const lines = d.lines?.length
      ? checkLines(
          c,
          d.lines.map((l) => ({ ...l, id: null })),
          d.accountId,
        )
      : null;
    if (d.lines?.length && (!lines || to)) return unchanged();
    const tx: Draft = {
      ...d,
      transferAccountId: to,
      payee,
      memo: d.memo.trim(),
      flag: d.flag || null,
      ...(lines ? { lines, amount: total(c, lines), categoryId: SPLIT } : { lines: undefined }),
    };
    const who = to ? `Transfer : ${name(to, '')}` : payee?.name ? `transaction: ${payee.name}` : 'transaction';
    return noted(
      `Added ${who} ${money(tx.amount)}`,
      [{ key: ids.entityId(), field: 'tx', before: null, after: tx }],
      'transaction-saved',
      d.accountId,
    );
  },

  edit(work, change) {
    const { c, isNew, name } = work;
    const id = change.edit;
    const e = transaction(c, id);
    if (!e || isNew(id)) return unchanged();
    const split = e.categoryId === SPLIT;
    const splitLineSide = isSplitLineTransfer(c, e);
    const row = draftOf(c, e);
    const who = named(work, e);
    const set = change.set;
    // Lines make it a split, or a split again with other lines; none, with a category, make a split a plain transaction.
    // A split's amount and category follow its lines, and a transfer is never split.
    const moveTo = change.moveTo !== row.accountId ? change.moveTo : undefined;
    const lines = set.lines === undefined ? undefined : checkLines(c, set.lines, moveTo ?? row.accountId);
    if (lines === null || (lines?.length && row.transferAccountId)) return unchanged();
    // A split with a transfer line is moved in YNAB 4 (as `moveTo` refuses it), also one that gets the line now.
    if (moveTo && lines?.some((l) => l.transferAccountId)) return unchanged('split-on-desktop');
    const splitting = Boolean(lines?.length);
    const unsplitting = split && lines !== undefined && !lines.length;
    if (unsplitting && (set.categoryId === undefined || set.categoryId === SPLIT)) return unchanged();
    const keepsLines = split && lines === undefined;
    // A transfer can be edited from either side; its amount is saved for the side it was entered from.
    const amount =
      splitting && lines
        ? total(c, lines)
        : keepsLines
          ? undefined
          : set.amount !== undefined && row.transferAccountId && set.accountId === row.transferAccountId
            ? -set.amount
            : set.amount;
    // A new payee is written before the transaction that names it, as desktop has seen Dollar Duty write it.
    const wanted: Partial<Values> = {
      ...(!row.transferAccountId && {
        payee:
          set.payee === undefined
            ? undefined
            : set.payee?.name.trim()
              ? { id: set.payee.id, name: set.payee.name.trim() }
              : null,
      }),
      date: set.date,
      amount,
      memo: set.memo,
      checkNumber: set.checkNumber,
      cleared: set.cleared,
      flag: set.flag === undefined ? undefined : set.flag || null,
      ...(!row.transferAccountId && { categoryId: splitting ? SPLIT : keepsLines ? undefined : set.categoryId }),
    };
    if (
      (wanted.date !== undefined && !isDate(wanted.date)) ||
      (wanted.amount !== undefined && !Number.isFinite(wanted.amount))
    )
      return unchanged();
    const facts = (Object.keys(wanted) as (keyof Values)[]).flatMap((field) => {
      const after = wanted[field];
      const before = FIELDS[field].read(c, id);
      return after === undefined || (FIELDS[field] as Field<unknown>).same(before, after, c)
        ? []
        : [{ key: id, field, before, after } as Fact];
    });
    facts.push(...transferCategory(c, e, set.categoryId));
    // Lines come last as a transaction becomes a split, and first as a split becomes plain, so an undo (last first)
    // finds each fact as the one after it left it.
    const lineFact =
      lines === undefined
        ? []
        : (() => {
            const before = FIELDS.lines.read(c, id) ?? [];
            return FIELDS.lines.same(before, lines, c) && !lines.some((l) => l.payee !== undefined)
              ? []
              : [{ key: id, field: 'lines', before, after: lines } as Fact];
          })();
    if (unsplitting) facts.unshift(...lineFact);
    else facts.push(...lineFact);
    if (moveTo) {
      const moved = moving(work, moveTo, [id]);
      if ('refused' in moved) return unchanged(moved.refused);
      // Before the edit's own facts: a reconciled one is made Cleared, then marked uncleared if asked; an undo (last first)
      // makes it Cleared, then Reconciled again, which `cleared` alone can't.
      facts.unshift(...moved.facts);
    }
    if (!facts.length) return unchanged();
    // The other side of a split's transfer line: its date goes to the split and its memo to the line, as desktop's do. Its
    // amount desktop gives the line but not the split, whose lines then don't add up, so it is changed in the split.
    if (splitLineSide && facts.some((f) => !['cleared', 'flag', 'checkNumber', 'date', 'memo'].includes(f.field)))
      return unchanged('split-line-side');
    const cleared = facts.length === 1 && facts[0].field === 'cleared' ? facts[0].after : null;
    // Changing or clearing a transaction approves it; marking
    // one uncleared leaves it for review. A matched one keeps its match, which approving would undo.
    if (cleared !== false && !isMatched(e)) facts.push(...approvalFacts(c, id));
    if (moveTo && facts.some((f) => f.field === 'accountId'))
      return noted(`Moved ${who} to ${name(moveTo, 'an account')}`, facts, 'moved-to-account');
    return cleared === null
      ? noted(`Edited ${who}`, facts, 'changes-saved')
      : noted(`${cleared ? 'Cleared' : 'Uncleared'} ${who}`, facts, cleared ? 'marked-cleared' : 'marked-uncleared');
  },

  remove(work, { remove: id }) {
    const { c, log, isNew, money } = work;
    const e = transaction(c, id);
    if (!e) return unchanged();
    if (isSplitLineTransfer(c, e)) return unchanged('split-line-side');
    if (isNew(id)) {
      // Not uploaded yet: deleting it undoes what added it.
      const step = [...log.steps].reverse().find((s) => {
        const made = creates(log, s)?.id;
        return made !== undefined && (made === id || transferPartnerId(made) === id);
      });
      return step ? { takesBack: step.act, done: 'transaction-deleted' } : unchanged();
    }
    const row = draftOf(c, e);
    return noted(
      `Deleted ${named(work, e)} ${money(row.amount)}`,
      [{ key: id, field: 'tx', before: row, after: null }],
      'transaction-deleted',
    );
  },

  approve({ c, name, money }, change) {
    const e = transaction(c, change.approve);
    if (!e) return unchanged();
    const facts = isMatched(e) ? matchApproval(c, e.entityId) : approvalFacts(c, e.entityId);
    if (!facts.length) return unchanged();
    const payeeName = name(String(e.payeeId ?? ''), '');
    return noted(
      `Approved ${payeeName ? `transaction: ${payeeName}` : 'transaction'} ${money(c.round(Number(e.amount ?? 0)))}`,
      facts,
      'transaction-approved',
    );
  },

  selection({ c, name }, change) {
    const set = change.set;
    if (
      'categoryId' in set &&
      set.categoryId !== null &&
      set.categoryId !== IMMEDIATE_INCOME &&
      set.categoryId !== DEFERRED_INCOME &&
      c.live(set.categoryId)?.entityType !== 'category'
    )
      return unchanged();
    const facts: Fact[] = [];
    const seen = new Set<string>();
    // Approving one side of a transfer approves the other, which may be selected too: each fact is written once.
    const add = (fs: Fact[]) => {
      for (const f of fs) {
        const k = `${f.key} ${f.field}`;
        if (!seen.has(k)) facts.push(f);
        seen.add(k);
      }
    };
    let count = 0;
    for (const id of new Set(change.selection)) {
      const e = transaction(c, id);
      if (!e) continue;
      const before = facts.length;
      if ('approved' in set) {
        add(isMatched(e) ? matchApproval(c, id) : approvalFacts(c, id));
      } else if ('cleared' in set) {
        if (e.cleared === 'Reconciled' || FIELDS.cleared.read(c, id) === set.cleared) continue;
        add([{ key: id, field: 'cleared', before: !set.cleared, after: set.cleared }]);
        // Clearing one approves it, as on its own; marking it uncleared leaves it for review.
        if (set.cleared && !isMatched(e)) add(approvalFacts(c, id));
      } else if ('memo' in set) {
        // The other side of a split's transfer line has its memo from the line.
        const was = FIELDS.memo.read(c, id) ?? '';
        const memo = set.memo.trim();
        if (isSplitLineTransfer(c, e) || was === memo) continue;
        add([{ key: id, field: 'memo', before: was, after: memo }]);
      } else if ('flag' in set) {
        const was = FIELDS.flag.read(c, id) ?? null;
        if (was !== (set.flag || null)) add([{ key: id, field: 'flag', before: was, after: set.flag || null }]);
      } else {
        // Splits keep their lines' categories; a transfer has one only on the budget's side of money leaving or entering
        // the budget, and a tracking account has none.
        const was = FIELDS.categoryId.read(c, id) ?? null;
        if (
          e.categoryId === SPLIT ||
          (draftOf(c, e).transferAccountId && !transferTakesCategory(c, e)) ||
          c.live(String(e.accountId))?.onBudget === false ||
          was === set.categoryId
        )
          continue;
        add([{ key: id, field: 'categoryId', before: was, after: set.categoryId }]);
      }
      if (facts.length > before) count++;
    }
    if (!facts.length) return unchanged();
    const many = `${count} transaction${count === 1 ? '' : 's'}`;
    if ('approved' in set)
      return noted(`Approved ${many}`, facts, count === 1 ? 'transaction-approved' : 'transactions-approved');
    if ('cleared' in set)
      return noted(
        `${set.cleared ? 'Cleared' : 'Uncleared'} ${many}`,
        facts,
        set.cleared ? 'marked-cleared' : 'marked-uncleared',
      );
    if ('flag' in set) return noted(`Flagged ${many}`, facts, 'flag-changed');
    if ('memo' in set)
      return noted(set.memo.trim() ? `Set the memo on ${many}` : `Cleared the memo on ${many}`, facts, 'memo-changed');
    return noted(
      `Categorized ${many} as ${set.categoryId ? name(set.categoryId, 'Income') : 'no category'}`,
      facts,
      'transactions-categorized',
    );
  },

  duplicate({ c, ids, account }, change) {
    if (!isDate(change.today)) return unchanged();
    const facts: Fact[] = [];
    for (const id of new Set(change.duplicate)) {
      const e = transaction(c, id);
      // One line's other side belongs to its split; a closed account takes no new transaction.
      if (!e || isSplitLineTransfer(c, e) || !account(String(e.accountId))) continue;
      const { checkNumber: _, ...row } = draftOf(c, e);
      const to = row.transferAccountId ? account(row.transferAccountId) : null;
      if (row.transferAccountId && !to) continue;
      facts.push({
        key: ids.entityId(),
        field: 'tx',
        before: null,
        after: { ...row, date: change.today, cleared: false, transferAccountId: to },
      });
    }
    if (!facts.length) return unchanged();
    return noted(
      `Duplicated ${facts.length} transaction${facts.length === 1 ? '' : 's'}`,
      facts,
      'transactions-duplicated',
    );
  },

  toSchedule(work, change) {
    const { c, isNew, money, ids, own } = work;
    const e = transaction(c, change.toSchedule);
    if (!e || !isDate(change.today)) return unchanged();
    // The other side of a split's line moves with its split.
    if (isSplitLineTransfer(c, e)) return unchanged('split-line-side');
    // Not uploaded yet: desktop has never seen it, so it is moved once it has been.
    if (change.move && isNew(e.entityId)) return unchanged('schedule-after-sync');
    const row = draftOf(c, e);
    let date = row.date;
    // Make recurring: a month on, and on, until it is after today.
    if (!change.move)
      do date = nextOccurrence('Monthly', date, 0);
      while (date <= change.today);
    const draft: ScheduleDraft = {
      accountId: row.accountId,
      transferAccountId: row.transferAccountId,
      date,
      amount: row.amount,
      payee: row.payee,
      categoryId: row.categoryId,
      memo: row.memo,
      flag: row.flag,
      frequency: change.move ? 'Once' : 'Monthly',
      ...(row.lines?.length && { lines: withOwn(row.lines, own) }),
    };
    const out = scheduleFacts(c, { addSchedule: draft }, ids, money);
    if (!('facts' in out)) return unchanged(out.done);
    if (!change.move) return noted(out.label, out.facts, 'schedule-added');
    return noted(
      `Moved ${named(work, e)} ${money(row.amount)} to scheduled`,
      [...out.facts, { key: e.entityId, field: 'tx', before: row, after: null }],
      'moved-to-scheduler',
    );
  },

  moveTo(work, change) {
    const moved = moving(work, change.moveTo, change.ids);
    if ('refused' in moved) return unchanged(moved.refused);
    const { facts, count, schedules } = moved;
    if (!count) return unchanged();
    const what = schedules === count ? 'scheduled transaction' : 'transaction';
    return noted(
      `Moved ${count} ${what}${count === 1 ? '' : 's'} to ${work.name(change.moveTo, 'an account')}`,
      facts,
      'moved-to-account',
    );
  },
};
