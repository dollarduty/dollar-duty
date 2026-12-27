// A new-YNAB budget's transactions, transfers and splits, written as the screens' own writers write them.
import { FIELDS } from '../budget/changes';
import type { Draft, Line } from '../budget/model';
import type { NynabSubtransaction, NynabTransaction } from '../core/nynab-types';
import {
  ACCOUNT_TYPES,
  IMMEDIATE_INCOME,
  preYnabDebtCategoryId,
  STARTING_BALANCE_PAYEE,
  transferPartnerId,
} from '../core/schema';
import type { Entity } from '../sync';
import { categoryOf, type Conversion, flagOf, payeesOf, plural, typeOf } from './nynab-source';
import type { ImportProgress } from './progress';

/**
 * The other side of each split's transfer line, by the line's id. The line names it, or it names the line; one that
 * names neither is matched as Actual's importer matches them, by accounts, date, amount and memo.
 */
function lineTransfers({ transactions, subs }: Conversion): Map<string, NynabTransaction> {
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const subById = new Map(subs.map((s) => [s.id, s]));
  const lineOther = new Map<string, NynabTransaction>();
  for (const t of transactions) {
    const line = t.transfer_transaction_id ? subById.get(t.transfer_transaction_id) : undefined;
    if (line?.transfer_account_id === t.account_id) lineOther.set(line.id, t);
  }
  for (const s of subs) {
    if (!s.transfer_account_id || lineOther.has(s.id)) continue;
    const other = s.transfer_transaction_id ? txById.get(s.transfer_transaction_id) : undefined;
    if (other?.account_id === s.transfer_account_id) lineOther.set(s.id, other);
  }
  const taken = new Set([...lineOther.values()].map((t) => t.id));
  const orphanTx = transactions.filter(
    (t) =>
      t.transfer_account_id &&
      !taken.has(t.id) &&
      !(t.transfer_transaction_id && txById.has(t.transfer_transaction_id)),
  );
  for (const s of subs) {
    if (!s.transfer_account_id || lineOther.has(s.id)) continue;
    const parent = txById.get(s.transaction_id);
    if (!parent) continue;
    const fits = orphanTx.filter(
      (t) =>
        !taken.has(t.id) &&
        t.account_id === s.transfer_account_id &&
        t.transfer_account_id === parent.account_id &&
        t.date === parent.date &&
        t.amount === -s.amount,
    );
    const match = fits.find((t) => (t.memo ?? '') === (s.memo ?? '')) ?? fits[0];
    if (match) {
      lineOther.set(s.id, match);
      taken.add(match.id);
    }
  }
  return lineOther;
}

/** A side's own state, which the writer can't know: cleared, approved and flagged as the source has it. */
function writeState(w: Conversion, id: string, t: NynabTransaction): void {
  const patch: Partial<Entity> = {};
  const cleared = t.cleared === 'reconciled' ? 'Reconciled' : t.cleared === 'cleared' ? 'Cleared' : 'Uncleared';
  const e = w.c.live(id);
  if (!e) return;
  if (e.cleared !== cleared) patch.cleared = cleared;
  // One the bank or an app brought in, still to be approved: YNAB 4 marks a row for review only when its source is
  // Imported. (Once approved it stays as entered by hand, so a bank file imported later can still match it.)
  if (!t.approved) Object.assign(patch, { accepted: false, ...(t.import_id && { source: 'Imported' }) });
  if (flagOf(t.flag_color) !== (e.flag ?? null)) patch.flag = flagOf(t.flag_color);
  if (t.import_id?.startsWith('YNAB:'))
    Object.assign(patch, { YNABID: t.import_id, importedPayee: t.import_payee_name_original?.trim() || null });
  if (Object.keys(patch).length) w.replica.write(id, patch);
}

/** Every transaction, each pair of a transfer written once, from its first side; the writer makes the other. */
export function* writeTransactions(w: Conversion): Generator<ImportProgress, void, void> {
  const { src, accounts, transactions, subs, accountId, onBudget, problems, dropped, changed, money, c } = w;
  yield w.progress('transactions', 0, transactions.length);
  const payeeOf = payeesOf(w);
  const accountType = new Map(accounts.map((a) => [a.id, typeOf(a)]));
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const subsOf = new Map<string, NynabSubtransaction[]>();
  for (const s of subs) subsOf.set(s.transaction_id, [...(subsOf.get(s.transaction_id) ?? []), s]);
  const lineOther = lineTransfers(w);
  const consumed = new Set([...lineOther.values()].map((t) => t.id));

  let unmatched = 0;
  let memos = 0;
  let linePayees = 0;
  let flagNames = 0;
  let transactionsDone = 0;
  for (const t of transactions) {
    transactionsDone++;
    yield w.progress('transactions', transactionsDone, transactions.length);
    if (consumed.has(t.id)) continue;
    if (t.flag_name?.trim()) flagNames++;
    const id = t.id.toUpperCase();
    const account = accountId.get(t.account_id);
    if (!account) {
      problems.push(`A transaction on ${t.date} is in an account the budget doesn’t have.`);
      continue;
    }
    const lines = subsOf.get(t.id) ?? [];
    const draft: Draft = {
      accountId: account,
      transferAccountId: null,
      date: t.date,
      amount: money(t.amount),
      payee: payeeOf(t.payee_id),
      categoryId: null,
      memo: t.memo ?? '',
      cleared: t.cleared !== 'uncleared',
      ...(t.cleared === 'reconciled' && { reconciled: true as const }),
      flag: flagOf(t.flag_color),
    };
    let partner: NynabTransaction | undefined;
    if (lines.length) {
      draft.lines = lines.map((s): Line => {
        if (s.payee_id && s.payee_id !== t.payee_id) linePayees++;
        const other = lineOther.get(s.id);
        if (s.transfer_account_id && !other) unmatched++;
        const to = other && accountId.get(other.account_id);
        // A transfer line keeps a category only when the money leaves the budget, as YNAB 4 keeps one.
        const keeps = onBudget.get(t.account_id) && !(other && onBudget.get(other.account_id));
        return {
          id: null,
          categoryId: keeps ? categoryOf(w, s.category_id) : null,
          amount: money(s.amount),
          memo: s.memo ?? '',
          ...(to && { transferAccountId: to }),
        };
      });
    } else if (t.transfer_account_id) {
      partner = t.transfer_transaction_id ? txById.get(t.transfer_transaction_id) : undefined;
      if (partner && partner.account_id === t.transfer_account_id && !consumed.has(partner.id)) {
        draft.transferAccountId = accountId.get(partner.account_id) ?? null;
        draft.categoryId = categoryOf(w, onBudget.get(t.account_id) ? t.category_id : partner.category_id);
        consumed.add(partner.id);
        if ((partner.memo ?? '').trim() !== (t.memo ?? '').trim()) memos++;
      } else {
        partner = undefined;
        unmatched++;
      }
    } else {
      draft.categoryId = onBudget.get(t.account_id) ? categoryOf(w, t.category_id) : null;
      // A debt the account started with: YNAB 4 keeps it in the account's Pre-YNAB Debt category, out of the budget. Another
      // app that took it from the budget as income below zero (Actual) keeps it so, or its months wouldn't come out the same.
      const type = accountType.get(t.account_id);
      if (
        !src.from &&
        type &&
        !ACCOUNT_TYPES[type].asset &&
        onBudget.get(t.account_id) &&
        t.amount < 0 &&
        draft.payee?.name === STARTING_BALANCE_PAYEE &&
        (draft.categoryId === null || draft.categoryId === IMMEDIATE_INCOME)
      )
        draft.categoryId = preYnabDebtCategoryId(account);
    }
    const why = FIELDS.tx.write(c, id, draft);
    if (why) {
      problems.push(`The transaction of ${t.date} couldn’t be made: ${why}.`);
      continue;
    }
    writeState(w, id, t);
    if (partner) writeState(w, transferPartnerId(id), partner);
    const written = (c.live(id)?.subTransactions as Entity[] | null | undefined) ?? [];
    lines.forEach((s, i) => {
      const other = lineOther.get(s.id);
      const otherId = written[i]?.transferTransactionId;
      if (other && typeof otherId === 'string') writeState(w, otherId, other);
    });
  }
  if (unmatched)
    changed.push(
      `${plural(unmatched, 'transfer')} whose other side isn’t in the export came in as plain transactions.`,
    );
  if (memos)
    changed.push(
      `${plural(memos, 'transfer')} had a different memo on each side; YNAB4 keeps one memo for both, the first side’s.`,
    );
  if (linePayees)
    dropped.push(`Payees of ${plural(linePayees, 'split line')} (YNAB4’s split lines have no payee of their own).`);
  if (flagNames) dropped.push(`Flag names on ${plural(flagNames, 'transaction')} (their colours are kept).`);
  w.done += transactions.length;
}
