// Reconciling an account and adjusting its balance as desktop does: Finish Reconciling and
// Adjust Balance. Each change becomes the facts
// it changes (src/engine/budget/changes/fields.ts); src/engine/budget/changes/record.ts records them.
import type { Entity } from '../../sync';
import { together } from './changing';
import type { Ctx, Draft, Fact, ReconcileDone } from '../model';
import { approvalFacts, draftOf, isMatched } from './records';
import type { Ids } from './log';
import {
  ACCOUNT_TYPES,
  type AccountType,
  AUTOMATIC_MEMO,
  IMMEDIATE_INCOME,
  MANUAL_ADJUSTMENT_PAYEE,
  preYnabDebtCategoryId,
  RECONCILE_ADJUSTMENT_PAYEE,
  STARTING_BALANCE_PAYEE,
} from '../../core/schema';

export type ReconcileChange =
  /**
   * Desktop's Finish Reconciling against a statement: its cleared transactions dated on or before `date` become
   * reconciled. When they and the reconciled ones don't come to `balance`, nothing changes unless `adjust`, which adds
   * desktop's adjustment transaction for the difference.
   */
  | { reconcile: string; date: string; balance: number; adjust?: boolean }
  /** Desktop's Adjust Balance: a transaction on `date` (today) bringing the working balance to `balance`. */
  | { adjustBalance: string; balance: number; date: string }
  /**
   * Takes back a Finish Reconciling that is no longer in the undo history (a device that keeps its own record of what it
   * reconciled, such as the command line): `transactions` that are still reconciled go back to cleared, the account's
   * last reconciled date and balance return to `lastReconciled`, and the `adjustment` it added, if any, is deleted.
   * Approvals stay: desktop never takes one back.
   */
  | {
      unreconcile: string;
      lastReconciled: { date: string | null; balance: number };
      transactions: string[];
      adjustment?: string;
    };

const KINDS = ['reconcile', 'adjustBalance', 'unreconcile'] as const;

type ReconcileOutcome = { facts: Fact[]; label: string; done: ReconcileDone } | { done: ReconcileDone | null };

/**
 * On budget, money held is income now and
 * money owed the account's Pre-YNAB Debt; off budget, no category.
 */
function categoryFor(account: Entity, income: boolean): string | null {
  if (account.onBudget === false) return null;
  return income ? IMMEDIATE_INCOME : preYnabDebtCategoryId(account.entityId);
}

const isAsset = (account: Entity) => ACCOUNT_TYPES[account.accountType as AccountType]?.asset ?? true;

function reconcileFacts(c: Ctx, change: ReconcileChange, ids: Ids, money: (n: number) => string): ReconcileOutcome {
  if ('unreconcile' in change) return unreconcileFacts(c, change);
  const id = 'reconcile' in change ? change.reconcile : change.adjustBalance;
  const account = c.live(id);
  if (account?.entityType !== 'account' || !/^\d{4}-\d{2}-\d{2}$/.test(change.date) || !Number.isFinite(change.balance))
    return { done: null };
  const name = String(account.accountName ?? '').trim();
  const transactions = [...c.replica.entities.values()].filter(
    (e) => e.entityType === 'transaction' && !e.isTombstone && e.accountId === id,
  );
  const sum = (ts: Entity[]) => c.round(ts.reduce((n, t) => n + Number(t.amount ?? 0), 0));
  const target = c.round(change.balance);
  const draft = (amount: number, payee: string, memo: string, categoryId: string | null): Draft => ({
    accountId: id,
    transferAccountId: null,
    date: change.date,
    amount,
    payee: { id: null, name: payee },
    categoryId,
    memo,
    cleared: true,
    flag: null,
  });

  if ('adjustBalance' in change) {
    // An account with nothing in it gets its starting balance; one whose only
    // transaction is today's empty starting balance has that set; any other gets an adjustment for the difference.
    if (!transactions.length) {
      const fact: Fact = {
        key: ids.entityId(),
        field: 'tx',
        before: null,
        after: draft(
          target,
          STARTING_BALANCE_PAYEE,
          '',
          categoryFor(account, target > 0 || (target === 0 && isAsset(account))),
        ),
      };
      return { facts: [fact], label: `Adjusted ${name} to ${money(target)}`, done: 'balance-adjusted' };
    }
    const only = transactions.length === 1 ? transactions[0] : undefined;
    const payeeOf = (t: Entity) => String(c.live(String(t.payeeId ?? ''))?.name ?? '').trim();
    if (
      only &&
      payeeOf(only) === STARTING_BALANCE_PAYEE &&
      only.date === change.date &&
      Number(only.amount ?? 0) === 0
    ) {
      if (target === 0) return { done: null };
      return {
        facts: [{ key: only.entityId, field: 'amount', before: 0, after: target }],
        label: `Adjusted ${name} to ${money(target)}`,
        done: 'balance-adjusted',
      };
    }
    const amount = c.round(target - sum(transactions));
    if (amount === 0) return { done: null };
    const fact: Fact = {
      key: ids.entityId(),
      field: 'tx',
      before: null,
      after: draft(amount, MANUAL_ADJUSTMENT_PAYEE, AUTOMATIC_MEMO, categoryFor(account, isAsset(account))),
    };
    return { facts: [fact], label: `Adjusted ${name} to ${money(target)}`, done: 'balance-adjusted' };
  }

  // The cleared transactions shown (dated on or before the statement)
  // and every reconciled one, against the statement's balance.
  const reconciled = transactions.filter((t) => t.cleared === 'Reconciled');
  const toMark = transactions.filter((t) => t.cleared === 'Cleared' && String(t.date) <= change.date);
  const difference = c.round(sum(toMark) + sum(reconciled) - target);
  if (difference !== 0 && !change.adjust) return { done: 'reconcile-unbalanced' };
  const facts: Fact[] = [];
  let reconciledBalance = sum(reconciled);
  if (difference !== 0) {
    // The adjustment is reconciled as it is made, on the statement's date, before the rest are marked.
    const adjustment = ids.entityId();
    facts.push({
      key: adjustment,
      field: 'tx',
      before: null,
      after: {
        ...draft(-difference, RECONCILE_ADJUSTMENT_PAYEE, AUTOMATIC_MEMO, categoryFor(account, isAsset(account))),
        reconciled: true,
      },
    });
    reconciledBalance = c.round(reconciledBalance - difference);
  }
  // markReconciled takes the account's reconciled balance before it marks the cleared ones.
  const before = {
    date: (account.lastReconciledDate as string | null) ?? null,
    balance: Number(account.lastReconciledBalance ?? 0),
  };
  facts.push({ key: id, field: 'lastReconciled', before, after: { date: change.date, balance: reconciledBalance } });
  for (const t of toMark) facts.push({ key: t.entityId, field: 'reconciled', before: false, after: true });
  // One that becomes reconciled is approved (an unmatched one; see approvalFacts).
  // Both sides of a transfer between two of the statement's transactions are approved once.
  const approving = new Set<string>();
  for (const t of toMark) {
    if (isMatched(t)) continue;
    for (const f of approvalFacts(c, t.entityId)) {
      if (approving.has(f.key)) continue;
      approving.add(f.key);
      facts.push(f);
    }
  }
  return { facts, label: `Reconciled ${name} at ${money(target)}`, done: 'account-reconciled' };
}

function unreconcileFacts(c: Ctx, change: Extract<ReconcileChange, { unreconcile: string }>): ReconcileOutcome {
  const account = c.live(change.unreconcile);
  if (account?.entityType !== 'account') return { done: null };
  const facts: Fact[] = [];
  const before = {
    date: (account.lastReconciledDate as string | null) ?? null,
    balance: Number(account.lastReconciledBalance ?? 0),
  };
  const after = { date: change.lastReconciled.date, balance: c.round(change.lastReconciled.balance) };
  if (before.date !== after.date || c.round(before.balance) !== after.balance)
    facts.push({ key: account.entityId, field: 'lastReconciled', before, after });
  for (const id of change.transactions) {
    const t = c.live(id);
    if (t?.entityType === 'transaction' && t.accountId === account.entityId && t.cleared === 'Reconciled')
      facts.push({ key: id, field: 'reconciled', before: true, after: false });
  }
  const adjustment = change.adjustment ? c.live(change.adjustment) : undefined;
  if (adjustment?.entityType === 'transaction')
    facts.push({ key: adjustment.entityId, field: 'tx', before: draftOf(c, adjustment), after: null });
  if (!facts.length) return { done: null };
  return { facts, label: `Undid reconciling ${String(account.accountName ?? '').trim()}`, done: 'reconcile-undone' };
}

export const reconcileChanges = together(KINDS, ({ c, ids, money }, change: ReconcileChange) =>
  reconcileFacts(c, change, ids, money),
);
