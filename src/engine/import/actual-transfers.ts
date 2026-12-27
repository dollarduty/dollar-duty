// Which of an Actual export's transfers YNAB 4 can hold as transfers, and how. YNAB 4 keeps a transfer's two sides alike,
// and Actual doesn't have to, so a pair is linked only where that moves no money and loses no category.
import type { ActualSplit, ActualTransaction } from './actual-types';

/** One side of a linked transfer: a transaction, or a split's line. */
export interface TransferSide {
  id: string;
  /** Where this side is, whatever the other side's payee says. */
  accountId: string;
  isLine: boolean;
  categoryId: string | null;
  memo: string;
}

export interface ActualTransfers {
  /** What the transaction or split line `id` is linked to; undefined when it comes in as a plain one. */
  otherSide(id: string): TransferSide | undefined;
  /** The day a transaction gets: its own, but for a transfer whose sides differ, which gets one for both. */
  dateOf(t: ActualTransaction): string;
  /** How many transfers had two dates. */
  redated: number;
  /** How many transactions and split lines Actual has as a transfer's side that aren't linked. */
  unlinked: number;
}

/** `onBudget` is whether each account is, by its id. A transaction and a split line never share an id: Actual keeps both in one table. */
export function pairTransfers(
  transactions: readonly ActualTransaction[],
  onBudget: ReadonlyMap<string, boolean>,
): ActualTransfers {
  type Side = { transaction: ActualTransaction; line?: ActualSplit };
  const sides = new Map<string, Side>();
  for (const t of transactions) {
    sides.set(t.id, { transaction: t });
    for (const line of t.splits) sides.set(line.id, { transaction: t, line });
  }
  const own = (s: Side) => s.line ?? s.transaction;

  // Transfers YNAB 4 can hold: both sides are here and opposite, neither is a split itself, and a category is only where
  // YNAB 4 keeps one, on the budget side of money leaving or entering the budget.
  const linked = new Map<string, TransferSide>();
  const link = (id: string, { transaction, line }: Side) => {
    const { id: otherId, categoryId, memo } = line ?? transaction;
    linked.set(id, { id: otherId, accountId: transaction.accountId, isLine: !!line, categoryId, memo });
  };
  const movedTo = new Map<string, string>();
  for (const [id, here] of sides) {
    const { transferId } = own(here);
    const there = transferId ? sides.get(transferId) : undefined;
    if (!transferId || !there || linked.has(id) || own(there).transferId !== id) continue;
    if (here.transaction.accountId === there.transaction.accountId || own(here).amount !== -own(there).amount) continue;
    if (
      (here.line && there.line) ||
      (!here.line && here.transaction.isSplit) ||
      (!there.line && there.transaction.isSplit)
    )
      continue;
    const [a, b] = here.line || !there.line ? [here, there] : [there, here];
    const [aOn, bOn] = [onBudget.get(a.transaction.accountId), onBudget.get(b.transaction.accountId)];
    const [aHas, bHas] = [a, b].map((s) => own(s).categoryId !== null);
    if (aOn && bOn && (aHas || bHas)) continue;
    // A split's transfer line keeps its category on the split's side only.
    if (a.line && !aOn && bOn) continue;
    link(id, there);
    link(transferId, here);
    if (a.transaction.date === b.transaction.date) continue;
    // The budget's side says the day, or the split; else the side the money left.
    const keep = a.line ? a : aOn !== bOn ? (aOn ? a : b) : own(a).amount < 0 ? a : b;
    movedTo.set((keep === a ? b : a).transaction.id, keep.transaction.date);
  }

  return {
    otherSide: (id) => linked.get(id),
    dateOf: (t) => movedTo.get(t.id) ?? t.date,
    redated: movedTo.size,
    unlinked: transactions
      .flatMap((t): (ActualTransaction | ActualSplit)[] => (t.isSplit ? t.splits : [t]))
      .filter((x) => x.transferAccountId && !linked.has(x.id)).length,
  };
}
