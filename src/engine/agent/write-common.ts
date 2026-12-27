// What every writing agent command does around its actual edit: sync first (the open budget does that), take a backup
// before the first write, then sync the edit up as this device, exactly as the phone does.
import type { BudgetView, Receipt } from '../budget/session';
import type { Ledger, RecordState } from '../budget/view';
import { problemWords } from '../words/problem';
import type { AgentContext, AgentSidecar, UndoBatch, WriteReport } from './types';
import { writeSidecar } from './sidecar';
import { newBatchId, nowIso } from './util';

/** Each command's records as they stood before its first write, to tell which of them its batch wrote. */
const recordsBefore = new WeakMap<AgentContext, ReadonlyMap<string, RecordState>>();

/** Notes the records as they stand, before a command's first change. */
export function noteRecords(ctx: AgentContext): void {
  recordsBefore.set(ctx, ctx.budget.ledger().records());
}

/** The ids of the records a change made: those in the budget now and not in `before`. */
export function madeSince(ctx: AgentContext, before: Ledger): string[] {
  const had = before.records();
  return [...ctx.budget.ledger().records().keys()].filter((id) => !had.has(id));
}

export async function backupBeforeWrite(ctx: AgentContext, view: BudgetView): Promise<{ file: string; folder: string }> {
  // In a group the backup is the group's, which reports it.
  if (ctx.group) return { file: '', folder: '' };
  noteRecords(ctx);
  if (view.status.kind === 'error' && view.status.problem) throw new Error(problemWords(view.status.problem));
  return ctx.budget.backupNow();
}

/**
 * Sends the edit up and fails when the budget did not take it: a sync error, or a receipt that desktop changed the same
 * thing first (the edit was not written, or desktop's version was kept) or that the edit was set aside. Callers record
 * their undo batch and import keys only after this, so a refused write leaves no record that it happened.
 */
export async function syncAfterWrite(ctx: AgentContext, batch?: UndoBatch): Promise<void> {
  if (ctx.group) return;
  const told: Receipt[] = [];
  const stop = ctx.watch((changed) => {
    if (changed.budget === ctx.budget.path) told.push(...changed.told);
  });
  try {
    await ctx.budget.sync();
  } finally {
    stop();
  }
  const view = ctx.budget.view();
  if (view.status.kind === 'error' && view.status.problem) throw new Error(problemWords(view.status.problem));
  const refused = told.flatMap((r) => {
    if (r.kind === 'desktop-changed') return [`${r.count} change${r.count === 1 ? '' : 's'} not written: another device had changed the same thing since`];
    if (r.kind === 'change-lost') return [`${r.count} change${r.count === 1 ? '' : 's'} lost: another device changed the same thing at the same time, and its version was kept`];
    if (r.kind === 'not-sent') return [`“${r.label}” was set aside and waits on this device: ${r.reason}`];
    return [];
  });
  if (refused.length) throw new Error(`The budget did not take this write. ${refused.join('; ')}. Read the budget again before retrying.`);
  const before = recordsBefore.get(ctx);
  if (batch && before) {
    batch.written = {};
    for (const [id, record] of ctx.budget.ledger().records()) if (before.get(id)?.revision !== record.revision) batch.written[id] = record.held();
  }
}

export function writeReport(_dryRun: boolean, backup?: { file: string; folder: string }, batch?: string): WriteReport {
  return {
    ...(batch && { batch }),
    ...(backup && { backup }),
    ...(backup && { backupNote: `Backup: ${backup.file} in ${backup.folder}` }),
  };
}

export function makeBatch(ctx: AgentContext, command: string, summary: string, actions: UndoBatch['actions']): UndoBatch {
  const batch = { id: ctx.group?.batch ?? newBatchId(), at: nowIso(ctx), command, summary, actions };
  ctx.group?.steps.push(batch);
  return batch;
}

export async function saveBatch(ctx: AgentContext, sidecar: AgentSidecar, batch: UndoBatch): Promise<string> {
  sidecar.undo = [batch, ...sidecar.undo.filter((b) => b.id !== batch.id)];
  await writeSidecar(ctx, sidecar);
  return batch.id;
}
