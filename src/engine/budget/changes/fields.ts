// The budget's fields as the phone changes them: each one read, compared and written the same way everywhere, on a
// replica of the budget. What a change is (src/engine/budget/changes/record.ts) and how the log applies changes (src/engine/budget/changes/log.ts)
// are built on these and know nothing of the entities' shapes.
import type { Handling } from '../../core/math';
import { recurrenceOf, startDayOf } from '../../core/schedule';
import {
  type AccountType,
  categoryBudgetId,
  flagOf,
  isCleared,
  isIncome,
  monthOfCategoryBudget,
  preYnabDebtCategoryId,
  SPLIT,
  transferPayeeId,
} from '../../core/schema';
import type { Entity } from '../../sync';
import { matchedCopies, originalOfCopy, writeImported, writeMatch, writeUnmatch } from './importing';
import {
  addAccount,
  addCategory,
  addMaster,
  cell,
  combinePayee,
  create,
  createSchedule,
  debtCategory,
  deleteAccount,
  draftOf,
  entry,
  formatsProblem,
  hideAccount,
  indexOf,
  isMatched,
  linesOf,
  newPayee,
  liveAs,
  liveOf,
  noteCheckNumber,
  onAccount,
  onTx,
  payeeName,
  removeCategory,
  renameAccount,
  sameAmount,
  scheduled,
  scheduleDraftOf,
  subCategoriesOf,
  subsOf,
  subTransactions,
  syncOtherSides,
  text,
  transaction,
  transferPayee,
} from './records';
import type { Ctx, Field, Line, RuleOperator, Values } from '../model';

const equal = <V>(a: V, b: V) => a === b;
const sameText = (a: string, b: string) => a.trim() === b.trim();

export const FIELDS: { [F in keyof Values]: Field<Values[F]> } = {
  // Only the budget's own metadata entity, never one added or removed (desktop throws at either), and only formats desktop has.
  budgetFormats: {
    read: (c, id) => {
      const e = c.live(id);
      if (e?.entityType !== 'budgetMetaData') return undefined;
      return {
        currencyLocale: String(e.currencyLocale ?? ''),
        dateLocale: String(e.dateLocale ?? ''),
        currencyISOSymbol: (e.currencyISOSymbol as string | null | undefined) ?? null,
      };
    },
    same: (a, b) =>
      a.currencyLocale === b.currencyLocale &&
      a.dateLocale === b.dateLocale &&
      a.currencyISOSymbol === b.currencyISOSymbol,
    write: (c, id, v) => {
      const problem = formatsProblem(v);
      if (problem) return problem;
      // biome-ignore lint/style/noNonNullAssertion: read gave the value this replaces, so the entity is live
      const e = c.live(id)!;
      const patch: Partial<Entity> = {};
      if (e.currencyLocale !== v.currencyLocale) patch.currencyLocale = v.currencyLocale;
      if (e.dateLocale !== v.dateLocale) patch.dateLocale = v.dateLocale;
      if (((e.currencyISOSymbol as string | null | undefined) ?? null) !== v.currencyISOSymbol)
        patch.currencyISOSymbol = v.currencyISOSymbol;
      if (Object.keys(patch).length) c.replica.write(id, patch);
      return undefined;
    },
  },
  budgeted: {
    read: (c, id) => Number(c.live(id)?.budgeted ?? 0),
    same: sameAmount,
    write: (c, id, v) => {
      // A card's payment category on new YNAB's rules is its Pre-YNAB Debt category, made when money is first assigned to it.
      const month = monthOfCategoryBudget(id);
      const categoryId = month ? id.slice(categoryBudgetId(month, '').length) : '';
      const accountId = categoryId.startsWith(preYnabDebtCategoryId(''))
        ? categoryId.slice(preYnabDebtCategoryId('').length)
        : null;
      if (accountId && !c.live(categoryId)) {
        if (c.live(accountId)?.entityType !== 'account') return 'The account is gone';
        const why = debtCategory(c, accountId);
        if (why) return why;
      }
      return cell(c, id, { budgeted: c.round(v) });
    },
  },
  overspending: {
    read: (c, id) => (c.live(id)?.overspendingHandling as Handling | null | undefined) ?? null,
    same: equal,
    write: (c, id, v) => cell(c, id, { overspendingHandling: v }),
  },
  note: {
    read: (c, id) => text(c.live(id)?.note),
    same: sameText,
    write: (c, id, v) => cell(c, id, { note: v.trim() || null }),
  },
  tx: {
    read: (c, id) => {
      const e = transaction(c, id);
      return e ? draftOf(c, e) : null;
    },
    // What a transaction must still look like for deleting it to be what the person meant. A transfer's payee
    // and category follow its accounts, so only plain transactions are held to them.
    same: (a, b, c) =>
      !a || !b
        ? a === b
        : a.date === b.date &&
          sameAmount(a.amount, b.amount, c) &&
          sameText(a.memo, b.memo) &&
          (Boolean(a.transferAccountId || b.transferAccountId) ||
            (a.categoryId === b.categoryId && payeeName(a.payee) === payeeName(b.payee))),
    write: (c, id, v) => {
      if (v) return create(c, id, v);
      // biome-ignore lint/style/noNonNullAssertion: a field is written only on a transaction the log already holds
      const e = transaction(c, id)!;
      const partner = e.transferTransactionId;
      const lines = subsOf(e);
      c.replica.write(id, { isTombstone: true });
      if (partner && transaction(c, String(partner))) c.replica.write(String(partner), { isTombstone: true });
      // A split's transfer lines take their other sides with them.
      syncOtherSides(c, id, lines);
    },
  },
  schedule: {
    read: (c, id) => {
      // A deleted one reads as none, so undoing its delete brings it back.
      const e = c.replica.entities.get(id);
      if (!e || (e.isTombstone && e.entityType === 'scheduledTransaction')) return null;
      if (e.entityType !== 'scheduledTransaction') return undefined;
      return scheduleDraftOf(c, e);
    },
    // What a schedule must still look like for deleting it to be what the person meant.
    same: (a, b, c) =>
      !a || !b
        ? a === b
        : a.date === b.date &&
          a.frequency === b.frequency &&
          sameAmount(a.amount, b.amount, c) &&
          sameText(a.memo, b.memo) &&
          a.transferAccountId === b.transferAccountId &&
          (Boolean(a.transferAccountId) ||
            (a.categoryId === b.categoryId && payeeName(a.payee) === payeeName(b.payee))),
    write: (c, id, v) =>
      v ? createSchedule(c, id, v, startDayOf(v.frequency, v.date)) : void c.replica.write(id, { isTombstone: true }),
  },
  recurrence: {
    read: (c, id) => {
      const e = scheduled(c, id);
      return e && (recurrenceOf(e) ?? undefined);
    },
    same: (a, b) => a.date === b.date && a.frequency === b.frequency && a.startDay === b.startDay,
    // Only what changed is written, so desktop's own advance of the date meanwhile is never carried back by an edit of another.
    write: (c, id, v) => {
      // biome-ignore lint/style/noNonNullAssertion: a recurrence is written only on a schedule the log holds
      const now = recurrenceOf(scheduled(c, id)!)!;
      return void c.replica.write(id, {
        ...(now.date !== v.date && { date: v.date }),
        ...(now.frequency !== v.frequency && { frequency: v.frequency }),
        ...(now.startDay !== v.startDay && { twiceAMonthStartDay: v.startDay }),
      });
    },
  },
  date: onTx(
    (e) => String(e.date),
    equal,
    (v) => ({ date: v }),
    true,
  ),
  amount: onTx(
    (e, c) => c.round(Number(e.amount ?? 0)),
    sameAmount,
    (v, _, c) => ({ amount: c.round(v) }),
    true,
  ),
  memo: onTx(
    (e) => text(e.memo),
    sameText,
    (v) => ({ memo: v.trim() || null }),
    true,
  ),
  cleared: onTx(
    (e) => isCleared(e.cleared),
    equal,
    (v, e) => ({ cleared: v ? (e.cleared === 'Reconciled' ? 'Reconciled' : 'Cleared') : 'Uncleared' }),
  ),
  reconciled: onTx(
    (e) => e.cleared === 'Reconciled',
    equal,
    (v) => ({ cleared: v ? 'Reconciled' : 'Cleared' }),
  ),
  // One side only: approving a transfer is a fact for each side.
  accepted: onTx(
    (e) => e.accepted !== false,
    equal,
    (v) => ({ accepted: v }),
  ),
  flag: onTx(
    (e) => (e.flag as string | null) ?? null,
    equal,
    (v) => ({ flag: flagOf(v) }),
  ),
  // A transaction's own: never copied to the other side of a transfer. One that reads as a number becomes its account's last.
  checkNumber: {
    read: (c, id) => {
      const e = transaction(c, id);
      return e && text(e.checkNumber);
    },
    same: sameText,
    write: (c, id, v) => {
      // biome-ignore lint/style/noNonNullAssertion: a check number is written only on a transaction the log already holds
      const e = transaction(c, id)!;
      c.replica.write(id, { checkNumber: v.trim() || null });
      noteCheckNumber(c, String(e.accountId), v.trim());
      return undefined;
    },
  },
  categoryId: onTx(
    (e) => (e.categoryId as string | null) ?? null,
    equal,
    (v) => ({ categoryId: v }),
  ),
  // The other side of a transfer now comes from (or goes to) the new account: its target and transfer payee follow.
  accountId: {
    read: (c, id) => {
      const e = entry(c, id);
      return e && String(e.accountId);
    },
    same: equal,
    write: (c, id, v) => {
      // biome-ignore lint/style/noNonNullAssertion: an account is written only on a transaction the log already holds
      const e = entry(c, id)!;
      if (c.live(v)?.entityType !== 'account') return 'Account not found in the budget';
      const partner =
        e.entityType === 'transaction' && e.transferTransactionId
          ? transaction(c, String(e.transferTransactionId))
          : undefined;
      // Desktop may have changed the transfer since: never one from an account to itself.
      if (e.targetAccountId === v || partner?.accountId === v)
        return 'A transfer can’t go to the account it comes from';
      c.replica.write(id, { accountId: v });
      if (e.entityType === 'transaction') noteCheckNumber(c, v, text(e.checkNumber));
      if (partner && partner.transferTransactionId === id)
        c.replica.write(partner.entityId, { targetAccountId: v, payeeId: transferPayee(c, v) });
      return undefined;
    },
  },
  // Lines make a transaction a split, with the amount they add up to; none leave its category and amount to their own facts.
  // A transaction's transfer lines have their other sides made, moved or deleted with them.
  lines: (() => {
    const field = onTx<Line[]>(
      (e, c) => (e.categoryId === SPLIT ? linesOf(c, e) : []),
      (a, b, c) =>
        a.length === b.length &&
        a.every(
          (l, i) =>
            l.categoryId === b[i].categoryId &&
            (l.transferAccountId ?? null) === (b[i].transferAccountId ?? null) &&
            sameAmount(l.amount, b[i].amount, c) &&
            sameText(l.memo, b[i].memo),
        ),
      (v, e, c) => {
        if (!v.length) return { subTransactions: [] };
        const subs = subTransactions(c, e.entityId, v, c.seed, undefined, e.entityType === 'scheduledTransaction');
        return {
          categoryId: SPLIT,
          amount: c.round(subs.reduce((sum, s) => sum + Number(s.amount), 0)),
          subTransactions: subs,
        };
      },
    );
    return {
      ...field,
      write: (c: Ctx, id: string, v: Line[]) => {
        // Read before the write, which changes the entity in place.
        const tx = transaction(c, id);
        const before = tx ? subsOf(tx) : null;
        const why = field.write(c, id, v);
        if (!why && before) syncOtherSides(c, id, before);
        return why;
      },
    };
  })(),
  account: {
    // Never added: null. Deleted since: gone, so an undo or redo of it is refused.
    read: (c, id) => {
      const e = c.replica.entities.get(id);
      if (!e) return null;
      if (e.isTombstone || e.entityType !== 'account') return undefined;
      return { name: text(e.accountName), type: e.accountType as AccountType, onBudget: e.onBudget !== false };
    },
    same: (a, b) => (!a || !b ? a === b : sameText(a.name, b.name) && a.type === b.type && a.onBudget === b.onBudget),
    write: (c, id, v) => {
      if (v) return addAccount(c, id, v);
      // Undoing an add: the account goes with what it brought, as desktop deletes an account. Its debt category's
      // month rows go too: desktop can't load a row whose category is gone.
      const debt = preYnabDebtCategoryId(id);
      const rows = liveOf(c, 'monthlyCategoryBudget')
        .filter((e) => e.categoryId === debt)
        .map((e) => e.entityId);
      for (const k of [id, transferPayeeId(id), debt, ...rows])
        if (c.live(k)) c.replica.write(k, { isTombstone: true });
    },
  },
  accountName: onAccount((e) => text(e.accountName), sameText, renameAccount),
  accountNote: onAccount(
    (e) => text(e.note),
    sameText,
    (c, id, v) => void c.replica.write(id, { note: v.trim() || null }),
  ),
  accountType: onAccount(
    (e) => e.accountType as AccountType,
    equal,
    (c, id, v) => void c.replica.write(id, { accountType: v }),
  ),
  hidden: onAccount((e) => e.hidden === true, equal, hideAccount),
  // Desktop's account editor switches this alone: the transactions keep their categories, and its math follows the account.
  accountOnBudget: onAccount(
    (e) => e.onBudget !== false,
    equal,
    (c, id, v) => void c.replica.write(id, { onBudget: v }),
  ),
  accountIndex: onAccount(
    (e) => Number(e.sortableIndex ?? 0),
    equal,
    (c, id, v) => void c.replica.write(id, { sortableIndex: v }),
  ),
  // A live account reads false; once deleted it reads as gone, so an undo of the delete is refused.
  accountDeleted: onAccount(() => false, equal, deleteAccount),
  lastReconciled: onAccount(
    (e) => ({ date: (e.lastReconciledDate as string | null) ?? null, balance: Number(e.lastReconciledBalance ?? 0) }),
    (a, b) => a.date === b.date && a.balance === b.balance,
    (c, id, v) => void c.replica.write(id, { lastReconciledDate: v.date, lastReconciledBalance: c.round(v.balance) }),
  ),
  category: {
    read: (c, id) => {
      const e = c.replica.entities.get(id);
      if (!e) return null;
      if (e.isTombstone || e.entityType !== 'category') return undefined;
      return { name: text(e.name), masterId: String(e.masterCategoryId) };
    },
    same: (a, b) => (!a || !b ? a === b : sameText(a.name, b.name) && a.masterId === b.masterId),
    write: addCategory,
  },
  master: {
    read: (c, id) => {
      const e = c.replica.entities.get(id);
      if (!e) return null;
      if (e.isTombstone || e.entityType !== 'masterCategory') return undefined;
      return { name: text(e.name) };
    },
    same: (a, b) => (!a || !b ? a === b : sameText(a.name, b.name)),
    write: addMaster,
  },
  categoryName: {
    read: (c, id) => (liveAs(c, id, 'category') ? text(c.live(id)?.name) : undefined),
    same: sameText,
    write: (c, id, v) => void c.replica.write(id, { name: v.trim() }),
  },
  /** A category's or master category's own note; '' removes it, written null as desktop's Delete leaves it. */
  categoryNote: {
    read: (c, id) =>
      liveAs(c, id, 'category') || liveAs(c, id, 'masterCategory') ? text(c.live(id)?.note) : undefined,
    same: sameText,
    write: (c, id, v) => void c.replica.write(id, { note: v.trim() || null }),
  },
  masterName: {
    read: (c, id) => (liveAs(c, id, 'masterCategory') ? text(c.live(id)?.name) : undefined),
    same: sameText,
    write: (c, id, v) => void c.replica.write(id, { name: v.trim() }),
  },
  categoryPlace: {
    read: (c, id) => {
      const e = liveAs(c, id, 'category');
      return e && { masterId: String(e.masterCategoryId), index: indexOf(e), name: text(e.name) };
    },
    same: (a, b) => a.masterId === b.masterId && a.index === b.index && sameText(a.name, b.name),
    write: (c, id, v) => {
      if (!liveAs(c, v.masterId, 'masterCategory')) return 'Group not found in the budget';
      c.replica.write(id, { masterCategoryId: v.masterId, sortableIndex: v.index, name: v.name.trim() });
    },
  },
  masterIndex: {
    read: (c, id) => (liveAs(c, id, 'masterCategory') ? indexOf(c.live(id) as Entity) : undefined),
    same: equal,
    write: (c, id, v) => void c.replica.write(id, { sortableIndex: v }),
  },
  masterLive: {
    read: (c, id) => {
      const e = c.replica.entities.get(id);
      return e?.entityType === 'masterCategory' ? !e.isTombstone : undefined;
    },
    same: equal,
    write: (c, id, v) => {
      // Desktop deletes a master category only once it is empty (throwExceptionIfCantDeleteMasterCategory), and shows
      // one again under its old id.
      if (!v && subCategoriesOf(c, id).length) return 'The group still has categories';
      c.replica.write(id, { isTombstone: !v });
    },
  },
  // As accountDeleted: once deleted, gone for good.
  categoryDeleted: {
    read: (c, id) => (liveAs(c, id, 'category') ? false : undefined),
    same: equal,
    write: (c, id) => void removeCategory(c, id),
  },
  // Desktop's Delete Master Category takes its categories with it.
  masterDeleted: {
    read: (c, id) => (liveAs(c, id, 'masterCategory') ? false : undefined),
    same: equal,
    write: (c, id) => {
      for (const s of subCategoriesOf(c, id)) removeCategory(c, s.entityId);
      return void c.replica.write(id, { isTombstone: true });
    },
  },
  payeeName: {
    read: (c, id) => (liveAs(c, id, 'payee') ? text(c.live(id)?.name) : undefined),
    same: sameText,
    write: (c, id, v) => void c.replica.write(id, { name: v.trim() }),
  },
  payeeMade: {
    read: (c, id) => (liveAs(c, id, 'payee') ? { name: text(c.live(id)?.name), categoryId: null } : null),
    same: (a, b) => !a === !b,
    write: (c, id, v) => {
      // One of its name made meanwhile is the one its lines find (view/line-payees.ts).
      if (v && !liveOf(c, 'payee').some((p) => text(p.name).toLowerCase() === v.name.toLowerCase()))
        c.replica.write(id, newPayee(v.name, v.categoryId));
      return undefined;
    },
  },
  payeeEnabled: {
    read: (c, id) => (liveAs(c, id, 'payee') ? c.live(id)?.enabled !== false : undefined),
    same: equal,
    write: (c, id, v) => void c.replica.write(id, { enabled: v }),
  },
  // As accountDeleted: a live payee reads null, and once combined it is gone, so an undo is refused.
  payeeCombined: { read: (c, id) => (liveAs(c, id, 'payee') ? null : undefined), same: equal, write: combinePayee },
  payeeRule: {
    read: (c, id) => {
      const e = liveAs(c, id, 'payeeStringCondition');
      return e
        ? { operator: e.operator as RuleOperator, operand: text(e.operand), payeeId: String(e.parentPayeeId) }
        : null;
    },
    same: (a, b) =>
      !a || !b
        ? a === b
        : (a.operator ?? 'Is') === (b.operator ?? 'Is') &&
          a.operand.toLowerCase() === b.operand.toLowerCase() &&
          a.payeeId === b.payeeId,
    write: (c, id, v) => {
      if (!v) return void c.replica.write(id, { isTombstone: true });
      if (!liveAs(c, v.payeeId, 'payee')) return 'Payee not found in the budget';
      // A rule removed and put back keeps its id, as one entity desktop can load again.
      c.replica.write(id, {
        ...(!c.replica.entities.has(id) && { entityType: 'payeeStringCondition' }),
        operator: v.operator ?? 'Is',
        operand: v.operand,
        parentPayeeId: v.payeeId,
        isTombstone: false,
      });
    },
  },
  payeeCategory: {
    read: (c, id) =>
      liveAs(c, id, 'payee') ? ((c.live(id)?.autoFillCategoryId as string | null | undefined) ?? null) : undefined,
    same: equal,
    write: (c, id, v) => {
      if (v !== null && !isIncome(v) && !liveAs(c, v, 'category')) return 'Category not found in the budget';
      c.replica.write(id, { autoFillCategoryId: v });
    },
  },
  payee: onTx(
    (e, c) => (e.payeeId ? { id: String(e.payeeId), name: text(c.live(String(e.payeeId))?.name) } : null),
    (a, b) => payeeName(a) === payeeName(b),
    (v, e, c) => ({ payeeId: c.payee(v, (e.categoryId as string | null) ?? null) }),
  ),
  imported: {
    // Not imported, or deleted since: none. What an undo must still find is the same import, unmatched.
    read: (c, id) => {
      const e = c.replica.entities.get(id);
      if (!e || e.isTombstone) return null;
      if (e.entityType !== 'transaction') return undefined;
      return {
        accountId: String(e.accountId),
        date: String(e.date),
        amount: c.round(Number(e.amount ?? 0)),
        payee: null,
        categoryId: (e.categoryId as string | null) ?? null,
        memo: (e.memo as string | null) ?? null,
        checkNumber: (e.checkNumber as string | null) ?? null,
        importedPayee: (e.importedPayee as string | null) ?? null,
        ynabId: text(e.YNABID),
        fitId: (e.FITID as string | null) ?? null,
        lines: null,
        transfer:
          e.targetAccountId && e.transferTransactionId
            ? { accountId: String(e.targetAccountId), partnerId: String(e.transferTransactionId) }
            : null,
      };
    },
    same: (a, b, c) =>
      !a || !b ? a === b : a.ynabId === b.ynabId && a.accountId === b.accountId && sameAmount(a.amount, b.amount, c),
    write: (c, id, v) => {
      if (v) return writeImported(c, id, v);
      // biome-ignore lint/style/noNonNullAssertion: read found it live
      const e = c.live(id)!;
      if (isMatched(e)) return 'The import has been matched since';
      c.replica.write(id, { isTombstone: true });
      // A transfer's other side goes with it, while it still points back.
      const other = e.transferTransactionId ? transaction(c, String(e.transferTransactionId)) : undefined;
      if (other && other.transferTransactionId === id) c.replica.write(other.entityId, { isTombstone: true });
      return undefined;
    },
  },
  importId: {
    read: (c, id) => {
      const e = transaction(c, id);
      return e && text(e.YNABID);
    },
    same: equal,
    write: (c, id, v) => void c.replica.write(id, { YNABID: v || null }),
  },
  match: {
    // No transaction (not imported yet) reads as unmatched, so an import's match is written after the import itself.
    read: (c, id) => {
      const e = transaction(c, id);
      const pair = e && isMatched(e) ? matchedCopies(e) : null;
      return pair ? { userId: originalOfCopy(pair.user.entityId) } : null;
    },
    same: (a, b) => (a?.userId ?? null) === (b?.userId ?? null),
    write: (c, id, v) => (v ? writeMatch(c, id, v.userId) : writeUnmatch(c, id)),
  },
  matchedCopies: {
    read: (c, id) => {
      const e = transaction(c, id);
      return e && ((e.matchedTransactions as Entity[] | null | undefined) ?? []).filter((m) => !m.isTombstone);
    },
    same: (a, b) => a.length === b.length && a.every((m, i) => m.entityId === b[i].entityId),
    write: (c, id, v) => void c.replica.write(id, { matchedTransactions: v }),
  },
};
