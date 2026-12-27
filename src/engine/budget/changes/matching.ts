// Bringing a bank's transactions into an account and pairing them with those entered by hand, as desktop's Import
// Transactions, match and Unmatch do. What pairs with what is importing.ts's.
import { SPLIT } from '../../core/schema';
import type { Entity } from '../../sync';
import { type Handlers, isDate, noted, unchanged, workOn } from './changing';
import { FIELDS } from './fields';
import { isMatched, isSplitLineTransfer, transaction } from './records';
import type { Fact, PayeeModes } from '../model';
import { canUnmatch, importCounts, type ImportPlan, type Planned, planImport } from './importing';
import type { Ids, Log } from './log';

export interface MatchingChanges {
  /**
   * Desktop's Import Transactions into one account: those imported before are left out, the rest wait for review,
   * each matched to one entered by hand where desktop would match them. One change, undone at once.
   */
  import: { import: ImportPlan };
  /** Match by hand (the web's Match): the import `bank`, waiting for review, and the transaction `user` entered by hand, in one account with one amount, become one, as an import's match does. */
  match: { match: { bank: string; user: string } };
  /** Desktop's Unmatch: a matched import and the transaction entered by hand become two again. */
  unmatch: { unmatch: string };
}

/** Nothing is made while only looking. */
const NO_IDS: Ids = { entityId: () => '', actId: () => '', now: () => 0 };

/** What `{ import: plan }` would do, row by row, before anything is written; null when the account can't take it. */
export function previewImport(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  plan: ImportPlan,
  modes: PayeeModes = {},
): Planned | null {
  const { c } = workOn(synced, log, NO_IDS);
  const e = c.live(plan.accountId);
  return e?.entityType === 'account' && !e.hidden ? planImport(c, plan, modes) : null;
}

export const matchingChanges: Handlers<MatchingChanges> = {
  import({ c, name, modes, account }, change) {
    const plan = change.import;
    if (!account(plan.accountId) || plan.rows.some((r) => !isDate(r.date) || !Number.isFinite(r.amount) || !r.ynabId))
      return unchanged();
    const planned = planImport(c, plan, modes);
    const facts: Fact[] = [];
    for (const { row, outcome: o } of planned.rows) {
      if (o.kind === 'already' && o.takesYnabId)
        facts.push({ key: o.existingId, field: 'importId', before: '', after: row.ynabId });
      if (o.kind === 'new' || o.kind === 'matched' || o.kind === 'transfer' || o.kind === 'transfer-merged')
        facts.push({ key: o.id, field: 'imported', before: null, after: o.tx });
      if (o.kind === 'matched') facts.push({ key: o.id, field: 'match', before: null, after: { userId: o.userId } });
      // The transfer's other side, just written, matched with the import already in its account.
      if (o.kind === 'transfer-merged' && o.tx.transfer)
        facts.push({ key: o.mergedWith, field: 'match', before: null, after: { userId: o.tx.transfer.partnerId } });
    }
    const sb = planned.startingBalance;
    if (sb) {
      facts.push({ key: sb.id, field: 'amount', before: sb.was.amount, after: sb.amount });
      if (sb.date !== sb.was.date) facts.push({ key: sb.id, field: 'date', before: sb.was.date, after: sb.date });
    }
    const counts = importCounts(planned);
    if (!facts.length) return { done: 'nothing-imported', imported: counts };
    const n = counts.imported;
    return {
      ...noted(
        `Imported ${n} transaction${n === 1 ? '' : 's'} into ${name(plan.accountId, 'an account')}`,
        facts,
        'transactions-imported',
        plan.accountId,
      ),
      imported: counts,
    };
  },

  match({ c, name, money }, change) {
    const bank = transaction(c, change.match.bank);
    const user = transaction(c, change.match.user);
    // Whatever writeMatch would leave alone is refused here, so the receipt doesn't claim a match that wasn't made.
    if (
      !bank ||
      !user ||
      bank.entityId === user.entityId ||
      isMatched(bank) ||
      isMatched(user) ||
      bank.accountId !== user.accountId ||
      bank.categoryId === SPLIT ||
      user.categoryId === SPLIT ||
      isSplitLineTransfer(c, bank) ||
      isSplitLineTransfer(c, user) ||
      c.round(Number(bank.amount ?? 0)) !== c.round(Number(user.amount ?? 0))
    )
      return unchanged();
    const payeeName = name(String(user.payeeId ?? bank.payeeId ?? ''), '');
    return noted(
      `Matched ${payeeName ? `transaction: ${payeeName}` : 'transaction'} ${money(c.round(Number(bank.amount ?? 0)))}`,
      [{ key: bank.entityId, field: 'match', before: null, after: { userId: user.entityId } }],
      'matched',
    );
  },

  unmatch({ c, name, money }, change) {
    const e = transaction(c, change.unmatch);
    if (!e || !isMatched(e)) return unchanged();
    if (!canUnmatch(e)) return unchanged('match-on-desktop');
    const pair = FIELDS.match.read(c, e.entityId) ?? null;
    if (!pair) return unchanged();
    const payeeName = name(String(e.payeeId ?? ''), '');
    return noted(
      `Unmatched ${payeeName ? `transaction: ${payeeName}` : 'transaction'} ${money(c.round(Number(e.amount ?? 0)))}`,
      [{ key: e.entityId, field: 'match', before: pair, after: null }],
      'unmatched',
    );
  },
};
