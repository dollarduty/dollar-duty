// Reconcile an account against a statement balance using the budget's reconcile maths and its Change path. Reports the
// difference, uncleared rows up to the statement date and likely causes; writes only when balanced or --adjust is given.
import { type Account, ACCOUNT_TYPES, type AccountType, IMMEDIATE_INCOME } from '../budget/model';
import { preYnabDebtCategoryId } from '../core';
import { AUTOMATIC_MEMO, RECONCILE_ADJUSTMENT_PAYEE } from '../core/schema';
import {
  clearedThrough,
  reconcileChange,
  reconcileDifference,
  reconcileMatches,
  statementBalance,
  unitsOf,
} from '../edit';
import type { AgentContext, UndoAction } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { backupBeforeWrite, madeSince, makeBatch, syncAfterWrite, writeReport } from './write-common';
import { daysBetween, parseDay, parseSigned, requireView, resolveAccount } from './util';

export interface ReconcileInput {
  account: string;
  balance: string | number;
  date: string;
  adjust?: boolean;
  /** A credit card or loan paid beyond what it owes: its statement balance is money it holds, not owed. */
  overpaid?: boolean;
  dryRun?: boolean;
}

export interface ReconcileCause {
  kind: 'single' | 'pair' | 'group' | 'sign-flip' | 'cleared-by-mistake' | 'wrong-account';
  description: string;
  transactionIds: string[];
  amount: number;
  accountId?: string;
  accountName?: string;
}

export interface ReconcileResult {
  summary: string;
  dryRun: boolean;
  account: { id: string; name: string };
  date: string;
  statementBalance: number;
  cleared: number;
  difference: number;
  balanced: boolean;
  uncleared: { id: string; date: string; payee: string; amount: number; memo: string; category: string }[];
  causes: ReconcileCause[];
  adjusted: boolean;
  adjustment: { amount: number; payee: string; categoryId: string | null; categoryName: string; memo: string } | null;
  reconciled: boolean;
  wouldReconcile: boolean;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

function adjustmentCategory(
  account: Account,
  view: ReturnType<typeof requireView>,
): { id: string | null; name: string } {
  if (!account.onBudget) return { id: null, name: 'Uncategorized' };
  const asset = ACCOUNT_TYPES[account.type as AccountType]?.asset ?? true;
  if (asset) {
    const cat = view.categories.find((c) => c.id === IMMEDIATE_INCOME);
    return { id: IMMEDIATE_INCOME, name: cat?.name ?? 'Income for this month' };
  }
  const id = preYnabDebtCategoryId(account.id);
  const cat = view.categories.find((c) => c.id === id);
  return { id, name: cat?.name ?? `Pre-YNAB Debt: ${account.name}` };
}

export async function reconcile(ctx: AgentContext, input: ReconcileInput): Promise<ReconcileResult> {
  const view = requireView(ctx);
  const account = resolveAccount(view, input.account);
  const date = parseDay(input.date);
  // As the screens take it: a liability's statement balance is what is owed, so the budget keeps it negative.
  const balance = statementBalance(
    account,
    parseSigned(input.balance, view.currency, 'balance'),
    Boolean(input.overpaid),
  );
  const f = view.currency.format;
  const digits = view.currency.digits;
  const cleared = clearedThrough(account, date, view.currency);
  const difference = reconcileDifference(account, { date, balance }, view.currency);
  const balanced = view.currency.sign(difference) === 0;
  const rows = ctx.budget.ledger().transactions;
  const accountRows = rows.filter((r) => r.accountId === account.id && r.date <= date);
  const uncleared = accountRows
    .filter((r) => !r.cleared && !r.reconciled)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((r) => ({ id: r.id, date: r.date, payee: r.payee, amount: r.amount, memo: r.memo, category: r.category }));

  const causes: ReconcileCause[] = [];
  if (!balanced) {
    const diff = unitsOf(difference, digits);
    const absUnits = Math.abs(diff);
    const sameUnits = (n: number) => unitsOf(n, digits);
    // The same matches the screens offer (reconcile-matches.ts), the likeliest first.
    for (const match of reconcileMatches(accountRows, date, difference, digits).matches.slice(0, 10)) {
      const named = match.map((r) => `${r.id} (${r.date} ${r.payee || '(no payee)'} ${f(r.amount)})`);
      causes.push({
        kind: match.length === 1 ? 'single' : match.length === 2 ? 'pair' : 'group',
        description:
          match.length === 1
            ? `Uncleared transaction ${named[0]} equals the difference.`
            : `Uncleared transactions ${named.slice(0, -1).join(', ')} and ${named[named.length - 1]} add up to the difference.`,
        transactionIds: match.map((r) => r.id),
        amount: difference,
      });
    }
    for (const r of accountRows) {
      const row = `ransaction ${r.id} (${r.date} ${r.payee || '(no payee)'} ${f(r.amount)})`;
      const cause = (kind: ReconcileCause['kind'], description: string) =>
        causes.push({ kind, description, transactionIds: [r.id], amount: r.amount });
      // An uncleared row entered backwards is out by its amount once cleared; a cleared one is already counted, so by twice it.
      if (sameUnits(r.amount) * (r.cleared ? 2 : 1) === -diff)
        cause(
          'sign-flip',
          `T${row} would explain the difference with the opposite sign; check if it was entered backwards.`,
        );
      if (r.cleared && !r.reconciled && sameUnits(r.amount) === -diff)
        cause(
          'cleared-by-mistake',
          `Cleared t${row} cancels the difference; check that it is on the statement, and not entered twice.`,
        );
    }
    const others = rows.filter(
      (r) =>
        r.accountId !== account.id &&
        Math.abs(daysBetween(r.date, date)) <= 31 &&
        Math.abs(sameUnits(r.amount)) === absUnits,
    );
    for (const r of others.slice(0, 10)) {
      causes.push({
        kind: 'wrong-account',
        description: `Transaction ${r.id} (${r.date} ${r.payee || '(no payee)'} ${f(r.amount)}) in ${r.accountName} has the same amount as the difference.`,
        transactionIds: [r.id],
        amount: r.amount,
        accountId: r.accountId,
        accountName: r.accountName,
      });
    }
  }

  const wouldReconcile = balanced || Boolean(input.adjust);
  const adjustmentPreview =
    input.adjust && !balanced
      ? (() => {
          const cat = adjustmentCategory(account, view);
          return {
            amount: difference,
            payee: RECONCILE_ADJUSTMENT_PAYEE,
            categoryId: cat.id,
            categoryName: cat.name,
            memo: AUTOMATIC_MEMO,
          };
        })()
      : null;

  const lines: string[] = [];
  if (balanced) lines.push(`${account.name} at ${date}: cleared ${f(cleared)} matches ${f(balance)}.`);
  else
    lines.push(
      `${account.name} at ${date}: cleared ${f(cleared)} vs statement ${f(balance)} — difference ${f(difference)}.`,
    );
  if (uncleared.length) {
    lines.push(`Uncleared rows up to ${date}: ${uncleared.length}`);
    for (const r of uncleared.slice(0, 20))
      lines.push(`  ${r.id} ${r.date} ${r.payee || '(no payee)'} ${f(r.amount)}${r.memo ? ` — ${r.memo}` : ''}`);
    if (uncleared.length > 20) lines.push(`  … ${uncleared.length - 20} more`);
  } else lines.push(`No uncleared rows up to ${date}.`);
  if (causes.length) {
    lines.push('Likely causes:');
    for (const c of causes) lines.push(`  [${c.kind}] ${c.description}`);
  }
  if (input.dryRun) {
    lines.push(
      wouldReconcile
        ? `Dry run: would reconcile ${account.name} at ${f(balance)}${adjustmentPreview ? ` with a ${f(adjustmentPreview.amount)} adjustment` : ''}. Nothing written.`
        : `Dry run: difference is ${f(difference)}; nothing would be marked reconciled without --adjust. Nothing written.`,
    );
    return {
      summary: lines.join('\n'),
      dryRun: true,
      account: { id: account.id, name: account.name },
      date,
      statementBalance: balance,
      cleared,
      difference,
      balanced,
      uncleared,
      causes,
      adjusted: false,
      adjustment: adjustmentPreview,
      reconciled: false,
      wouldReconcile,
    };
  }
  if (!wouldReconcile) {
    lines.push('Nothing was marked reconciled. Fix the difference, or pass --adjust to add an adjustment row.');
    return {
      summary: lines.join('\n'),
      dryRun: false,
      account: { id: account.id, name: account.name },
      date,
      statementBalance: balance,
      cleared,
      difference,
      balanced,
      uncleared,
      causes,
      adjusted: false,
      adjustment: null,
      reconciled: false,
      wouldReconcile: false,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  // What undo needs to take this back by itself, not through the budget's history (which keeps only the latest edits):
  // the account's reconciled date and balance before, and the cleared rows this marks.
  const before = ctx.budget.ledger();
  const lastReconciled = before.account(account.id)?.lastReconciled ?? { date: null, balance: 0 };
  const marked = before.transactions
    .filter((t) => t.accountId === account.id && t.cleared && !t.reconciled && t.date <= date)
    .map((t) => t.id);
  const change = reconcileChange(account.id, date, balance, Boolean(input.adjust));
  if (!change) throw new Error('Reconcile needs a valid date and balance.');
  const saved = ctx.budget.change(change);
  if (!saved.saved) throw new Error(`Reconciling ${account.name} was not saved.`);
  const afterHistory = ctx.budget.view().history[0]?.id;
  if (afterHistory === beforeHistory) {
    lines.push('The budget did not change anything.');
    return {
      summary: lines.join('\n'),
      dryRun: false,
      account: { id: account.id, name: account.name },
      date,
      statementBalance: balance,
      cleared,
      difference,
      balanced,
      uncleared,
      causes,
      adjusted: false,
      adjustment: null,
      reconciled: false,
      wouldReconcile,
      ...writeReport(false, backup),
    };
  }
  const adjusted = Boolean(adjustmentPreview);
  const adjustmentId = madeSince(ctx, before).find(
    (id) => ctx.budget.ledger().transaction(id)?.accountId === account.id,
  );
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: {
        unreconcile: account.id,
        lastReconciled,
        transactions: marked,
        ...(adjustmentId && { adjustment: adjustmentId }),
      },
      description: `Undo reconcile of ${account.name} at ${f(balance)}${adjusted ? ` (removes the ${f(difference)} adjustment)` : ''}`,
    },
  ];
  const summary = [
    ...lines,
    `Reconciled ${account.name} at ${f(balance)}${adjustmentPreview ? ` with ${f(adjustmentPreview.amount)} ${adjustmentPreview.payee} (${adjustmentPreview.categoryName})` : ''}.`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'reconcile', `Reconciled ${account.name} at ${f(balance)}`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    account: { id: account.id, name: account.name },
    date,
    statementBalance: balance,
    cleared,
    difference,
    balanced,
    uncleared,
    causes,
    adjusted,
    adjustment: adjustmentPreview,
    reconciled: true,
    wouldReconcile,
    ...writeReport(false, backup, batch.id),
  };
}
