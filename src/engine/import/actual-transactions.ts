// An Actual Budget export's transactions and split lines in new YNAB's shape, with their payees and categories, and for the
// report, what isn't as it was. A schedule's payee, category and memo go by the same rules (actual-convert.ts).
import { idFromSeed } from '../budget/changes';
import type { NynabPayee, NynabSubtransaction, NynabTransaction } from '../core/nynab-types';
import type { ActualMonthFigures } from './actual-math';
import type { ActualTransfers, TransferSide } from './actual-transfers';
import type { ActualBudget, ActualCategory, ActualTransaction } from './actual-types';

export const INCOME = 'actual/income';
export const NEXT_MONTH_INCOME = 'actual/income-next-month';

/** Hundredths, as Actual keeps every currency's money, in milliunits. */
export const milli = (hundredths: number) => hundredths * 10;
/** A memo with a category's name in front, as a bank file's unknown category goes (importing.ts). */
const named = (name: string, memo: string) => (memo.trim() ? `${name} - ${memo.trim()}` : name);
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** YNAB 4's ids are GUIDs, as Actual's nearly always are; one that isn't gets one made from it. */
export const guid = (id: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : idFromSeed(`actual/${id}`);

/** A memo, and whether an income category's name was put at the front of it. */
interface Memo {
  text: string;
  namesIncome: boolean;
}

/** Where what is in one of Actual's categories goes. */
export interface CategoryRules {
  /** The category it gets; null for none. `month` is null for a schedule, whose income is this month's. */
  categoryOf(id: string | null, month: string | null): string | null;
  /** The name of the income category `id`, which an account on the budget keeps in the memo; undefined for any other. */
  incomeNameOf(id: string | null, onBudgetHere: boolean): string | undefined;
  /** Its memo: the income category's name goes where a bank file's unknown category does (importing.ts), "<name> - <memo>". */
  memoOf(memo: string, id: string | null, onBudgetHere: boolean): Memo;
}

/** `figures` say which months hold which categories' income for the next. */
export function categoryRules(
  categories: readonly ActualCategory[],
  figures: readonly ActualMonthFigures[],
): CategoryRules {
  const incomeName = new Map(categories.filter((c) => c.isIncome).map((c) => [c.id, c.name.trim()]));
  const expense = new Set(categories.filter((c) => !c.isIncome).map((c) => c.id));
  const holds = new Map(figures.map((m) => [m.month, m.heldIncome]));
  const incomeNameOf = (id: string | null, onBudgetHere: boolean) =>
    id !== null && onBudgetHere ? incomeName.get(id) : undefined;
  return {
    categoryOf(id, month) {
      if (id === null) return null;
      if (incomeName.has(id)) return month && holds.get(month)?.has(id) ? NEXT_MONTH_INCOME : INCOME;
      return expense.has(id) ? id : null;
    },
    incomeNameOf,
    memoOf(memo, id, onBudgetHere) {
      const name = incomeNameOf(id, onBudgetHere);
      return name ? { text: named(name, memo), namesIncome: true } : { text: memo, namesIncome: false };
    },
  };
}

export interface PayeeBook {
  /** Actual's payees, then the accounts `payeeOf` has made payees of so far. */
  payees: readonly NynabPayee[];
  /** A plain transaction's payee; for a transfer that can't be one, the other account's name. */
  payeeOf(x: { payeeId: string | null; transferAccountId: string | null }): string | null;
  /** The name of one of Actual's payees. */
  nameOf(id: string): string | undefined;
}

export function payeeBook(src: Pick<ActualBudget, 'accounts' | 'payees'>): PayeeBook {
  const accountName = new Map(src.accounts.map((a) => [a.id, a.name.trim()]));
  const payeeName = new Map(src.payees.map((p) => [p.id, p.name.trim()]));
  const payees: NynabPayee[] = src.payees.map((p) => ({ id: p.id, name: p.name, deleted: false }));
  const accountPayees = new Set<string>();
  return {
    payees,
    nameOf: (id) => payeeName.get(id),
    payeeOf(x) {
      const name = x.transferAccountId ? accountName.get(x.transferAccountId) : undefined;
      if (!name) return x.payeeId;
      const id = `actual/account/${x.transferAccountId}`;
      if (!accountPayees.has(id)) {
        accountPayees.add(id);
        payees.push({ id, name, deleted: false });
      }
      return id;
    },
  };
}

/** What a split comes to: Actual counts its lines, not its own amount, where the two differ. */
const amountOf = (t: ActualTransaction) => (t.isSplit ? t.splits.reduce((n, s) => n + s.amount, 0) : t.amount);

/**
 * Splitting a transaction on Actual's screens moves its payee to the lines (loot-core/src/shared/transactions.ts,
 * splitTransaction). YNAB 4's lines have none, so the split gets the first line's back, and a line paid to someone else says who.
 */
const splitPayeeOf = (t: ActualTransaction) =>
  t.payeeId ?? t.splits.find((s) => s.payeeId && !s.transferAccountId)?.payeeId ?? null;

/** YNAB 4 keeps one memo for a transfer's two sides, so an income category on either side names itself on both. */
function transactionMemo(
  t: ActualTransaction,
  other: TransferSide | undefined,
  onBudget: ReadonlyMap<string, boolean>,
  rules: CategoryRules,
): Memo {
  const here = onBudget.get(t.accountId) ?? false;
  if (other && !other.isLine && !(here && t.categoryId)) {
    const name = rules.incomeNameOf(other.categoryId, onBudget.get(other.accountId) ?? false);
    // Not counted as named here: the other side is.
    if (name) return { text: named(name, other.memo), namesIncome: false };
  }
  if (t.startingBalance || t.isSplit) return { text: t.memo, namesIncome: false };
  return rules.memoOf(t.memo, t.categoryId, here);
}

export interface ConvertedTransactions {
  /** Their accounts, and those of the transfers, are still by Actual's ids. */
  transactions: NynabTransaction[];
  subtransactions: NynabSubtransaction[];
  /** What each month alone has with no category in the accounts on the budget, in hundredths. */
  uncategorizedIn: ReadonlyMap<string, number>;
  dropped: string[];
  changed: string[];
}

/** The transactions and split lines, in Actual's order. An account that has to be a payee is added to the payee book. */
export function transactionsOf(
  all: readonly ActualTransaction[],
  transfers: ActualTransfers,
  onBudget: ReadonlyMap<string, boolean>,
  rules: CategoryRules,
  { payeeOf, nameOf }: PayeeBook,
): ConvertedTransactions {
  const transactions: NynabTransaction[] = [];
  const subtransactions: NynabSubtransaction[] = [];
  const uncategorizedIn = new Map<string, number>();
  let incomeNames = 0;
  let linePayees = 0;
  for (const t of all) {
    const date = transfers.dateOf(t);
    const month = date.slice(0, 7);
    const here = onBudget.get(t.accountId) ?? false;
    const none = (n: number) => here && uncategorizedIn.set(month, (uncategorizedIn.get(month) ?? 0) + n);
    const other = transfers.otherSide(t.id);
    const splitPayee = t.isSplit ? splitPayeeOf(t) : null;
    const memo = transactionMemo(t, other, onBudget, rules);
    if (memo.namesIncome) incomeNames++;
    const category = t.isSplit ? null : rules.categoryOf(t.categoryId, t.date.slice(0, 7));
    transactions.push({
      id: guid(t.id),
      date,
      amount: milli(amountOf(t)),
      memo: memo.text,
      cleared: t.reconciled ? 'reconciled' : t.cleared ? 'cleared' : 'uncleared',
      approved: true,
      account_id: t.accountId,
      payee_id: other ? null : payeeOf(t.isSplit ? { ...t, payeeId: splitPayee } : t),
      category_id: category,
      transfer_account_id: other?.accountId ?? null,
      transfer_transaction_id: other ? guid(other.id) : null,
      deleted: false,
    });
    if (!t.isSplit) {
      if (category === null) none(t.amount);
      continue;
    }
    for (const s of t.splits) {
      const lineCategory = rules.categoryOf(s.categoryId, month);
      if (lineCategory === null) none(s.amount);
      const paidTo = s.payeeId && !s.transferAccountId && s.payeeId !== splitPayee ? nameOf(s.payeeId) : undefined;
      if (paidTo) linePayees++;
      const lineMemo = rules.memoOf(paidTo ? named(paidTo, s.memo) : s.memo, s.categoryId, here);
      if (lineMemo.namesIncome) incomeNames++;
      const lineOther = transfers.otherSide(s.id);
      subtransactions.push({
        id: guid(s.id),
        transaction_id: guid(t.id),
        amount: milli(s.amount),
        memo: lineMemo.text,
        payee_id: null,
        category_id: lineCategory,
        transfer_account_id: lineOther?.accountId ?? null,
        transfer_transaction_id: lineOther ? guid(lineOther.id) : null,
        deleted: false,
      });
    }
  }
  const bankIds = all.filter((t) => t.importedId).length;
  return {
    transactions,
    subtransactions,
    uncategorizedIn,
    dropped: bankIds ? [`The bank’s own ids on ${plural(bankIds, 'imported transaction')}.`] : [],
    changed: changedWords({
      incomeNames,
      linePayees,
      unlinked: transfers.unlinked,
      redated: transfers.redated,
      unevenSplits: all.filter((t) => t.isSplit && amountOf(t) !== t.amount).length,
    }),
  };
}

/** What isn't as it was in Actual, for the report, from how many there are of each. */
function changedWords(count: {
  incomeNames: number;
  linePayees: number;
  unlinked: number;
  redated: number;
  unevenSplits: number;
}): string[] {
  const changed: string[] = [];
  if (count.incomeNames)
    changed.push(
      `Income categories are one in YNAB4, Income: the name of each is at the front of the memo on ${plural(count.incomeNames, 'transaction or split line', 'transactions and split lines')}.`,
    );
  if (count.linePayees)
    changed.push(
      `YNAB4’s split lines have no payee of their own: where a line’s isn’t the split’s, its name is at the front of the memo, on ${plural(count.linePayees, 'line')}.`,
    );
  if (count.unlinked)
    changed.push(
      `${plural(count.unlinked, 'transfer side')} YNAB4 can’t link to the other (it is missing, or the two don’t match) came in as plain transactions, with the other account as payee.`,
    );
  if (count.redated)
    changed.push(`${plural(count.redated, 'transfer')} had a different date on each side; YNAB4 keeps one for both.`);
  if (count.unevenSplits)
    changed.push(
      `${plural(count.unevenSplits, 'split')} whose lines don’t add up to its amount came in as the total of the lines, which is what Actual counts in the account.`,
    );
  return changed;
}
