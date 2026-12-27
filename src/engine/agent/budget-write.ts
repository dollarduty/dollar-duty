// Assigning to a category and moving money between categories, through the budget Change path the screens use.
import type { BudgetView } from '../budget/session';
import { roundAmount } from '../budget/model';
import type { AgentContext, UndoAction } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { backupBeforeWrite, makeBatch, syncAfterWrite, writeReport } from './write-common';
import { parseMonth, parsePositive, parseSigned, requireView, resolveCategory } from './util';

export interface AssignInput {
  month: string;
  category: string;
  amount: string | number;
  dryRun?: boolean;
}

export interface AssignResult {
  summary: string;
  dryRun: boolean;
  month: string;
  category: { id: string; name: string };
  before: number;
  after: number;
  changed: boolean;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

export async function assign(ctx: AgentContext, input: AssignInput): Promise<AssignResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const month = parseMonth(input.month);
  const category = resolveCategory(view, input.category);
  const amount = parseSigned(input.amount, view.currency, 'amount');
  const before = ledger.budgeted(month, category.id);
  const after = roundAmount(amount, view.currency.digits);
  const f = view.currency.format;
  if (view.currency.sign(after - before) === 0) {
    return {
      summary: `${category.name} in ${month} is already Budgeted ${f(before)}. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      month,
      category: { id: category.id, name: category.name },
      before,
      after,
      changed: false,
    };
  }
  if (input.dryRun) {
    return {
      summary: `Dry run: would set ${category.name} in ${month} from Budgeted ${f(before)} to ${f(after)}. Nothing written.`,
      dryRun: true,
      month,
      category: { id: category.id, name: category.name },
      before,
      after,
      changed: true,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ budget: after, month, categoryId: category.id });
  if (!saved.saved) throw new Error(`The assignment to ${category.name} was not saved.`);
  if (ctx.budget.view().history[0]?.id === beforeHistory) {
    return {
      summary: `The budget did not change ${category.name} in ${month}.`,
      dryRun: false,
      month,
      category: { id: category.id, name: category.name },
      before,
      after,
      changed: false,
      ...writeReport(false, backup),
    };
  }
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: { budget: before, month, categoryId: category.id },
      description: `Set ${category.name} in ${month} back to Budgeted ${f(before)}`,
    },
  ];
  const summary = [
    `${category.name} in ${month}: Budgeted ${f(before)} → ${f(after)}`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'assign', `Set ${category.name} in ${month} to ${f(after)}`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    month,
    category: { id: category.id, name: category.name },
    before,
    after,
    changed: true,
    ...writeReport(false, backup, batch.id),
  };
}

export interface MoveMoneyInput {
  month: string;
  from: string;
  to: string;
  amount: string | number;
  dryRun?: boolean;
}

export interface MoveMoneyResult {
  summary: string;
  dryRun: boolean;
  month: string;
  from: { id: string; name: string; before: number; after: number };
  to: { id: string; name: string; before: number; after: number };
  amount: number;
  changed: boolean;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

export async function moveMoney(ctx: AgentContext, input: MoveMoneyInput): Promise<MoveMoneyResult> {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const month = parseMonth(input.month);
  const from = resolveCategory(view, input.from);
  const to = resolveCategory(view, input.to);
  if (from.id === to.id) throw new Error('Choose two different categories to move money between.');
  const amount = parsePositive(input.amount, view.currency, 'amount');
  const fromBefore = ledger.budgeted(month, from.id);
  const toBefore = ledger.budgeted(month, to.id);
  const fromAfter = roundAmount(fromBefore - amount, view.currency.digits);
  const toAfter = roundAmount(toBefore + amount, view.currency.digits);
  const f = view.currency.format;
  if (input.dryRun) {
    return {
      summary: `Dry run: would move ${f(amount)} in ${month} from ${from.name} (Budgeted ${f(fromBefore)} → ${f(fromAfter)}) to ${to.name} (Budgeted ${f(toBefore)} → ${f(toAfter)}). Nothing written.`,
      dryRun: true,
      month,
      from: { id: from.id, name: from.name, before: fromBefore, after: fromAfter },
      to: { id: to.id, name: to.name, before: toBefore, after: toAfter },
      amount,
      changed: true,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ move: amount, month, from: from.id, to: to.id });
  if (!saved.saved) throw new Error(`The move from ${from.name} to ${to.name} was not saved.`);
  if (ctx.budget.view().history[0]?.id === beforeHistory) {
    return {
      summary: `The budget did not move money from ${from.name} to ${to.name}.`,
      dryRun: false,
      month,
      from: { id: from.id, name: from.name, before: fromBefore, after: fromBefore },
      to: { id: to.id, name: to.name, before: toBefore, after: toBefore },
      amount,
      changed: false,
      ...writeReport(false, backup),
    };
  }
  const after = ctx.budget.ledger();
  const fromNow = after.budgeted(month, from.id);
  const toNow = after.budgeted(month, to.id);
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: { move: amount, month, from: to.id, to: from.id },
      description: `Move ${f(amount)} in ${month} back from ${to.name} to ${from.name}`,
    },
  ];
  const summary = [
    `Moved ${f(amount)} in ${month} from ${from.name} (Budgeted ${f(fromBefore)} → ${f(fromNow)}) to ${to.name} (Budgeted ${f(toBefore)} → ${f(toNow)})`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'move-money', `Moved ${f(amount)} in ${month} from ${from.name} to ${to.name}`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    month,
    from: { id: from.id, name: from.name, before: fromBefore, after: fromNow },
    to: { id: to.id, name: to.name, before: toBefore, after: toNow },
    amount,
    changed: true,
    ...writeReport(false, backup, batch.id),
  };
}

// Keep the view type in this module's public imports.
export type { BudgetView };
