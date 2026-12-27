// What every writing agent command does around its actual edit: sync first (the open budget does that), read the undo
// record and take a backup before the first write (beginWrite), then sync the edit up as this device, exactly as the phone
// does, and record how to undo it (finishWrite).
import type { BudgetView, Receipt } from '../budget/session';
import type { Ledger, RecordState } from '../budget/view';
import { problemWords } from '../words/problem';
import { readSidecar, writeSidecar } from './sidecar';
import type { AgentContext, AgentSidecar, UndoBatch, WriteReport } from './types';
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

export async function backupBeforeWrite(
  ctx: AgentContext,
  view: BudgetView,
): Promise<{ file: string; folder: string }> {
  // In a group the backup is the group's, which reports it.
  if (ctx.group) return { file: '', folder: '' };
  noteRecords(ctx);
  refuseOnProblem(view);
  return ctx.budget.backupNow();
}

function refuseOnProblem(view: BudgetView): void {
  if (view.status.kind === 'error' && view.status.problem) throw new Error(problemWords(view.status.problem));
}

/** What a write holds from before its edit until its end. */
export interface Writing {
  backup: { file: string; folder: string };
  sidecar: AgentSidecar;
}

/**
 * Before a command's edit: its undo record, then a backup. The record is read first, so one that can't be read refuses the
 * write while nothing has changed. A command that read its `sidecar` already hands it over.
 */
export async function beginWrite(ctx: AgentContext, view: BudgetView, sidecar?: AgentSidecar): Promise<Writing> {
  if (!ctx.group) refuseOnProblem(view);
  const record = sidecar ?? (await readSidecar(ctx));
  return { sidecar: record, backup: await backupBeforeWrite(ctx, view) };
}

/**
 * Makes a command's changes in the budget's draft: all are kept, or, when `work` throws or the device has no room for them,
 * none is. `unsaved` begins what is said of the latter ("The transactions were not saved"). In a group the draft is the
 * group's, which then keeps none of its writes.
 */
export async function allOrNone<T>(ctx: AgentContext, unsaved: string, work: () => T): Promise<T> {
  const { group, budget } = ctx;
  if (group) {
    try {
      return work();
    } catch (e) {
      group.failed ??= e instanceof Error ? e : new Error(String(e));
      throw e;
    }
  }
  let made = false;
  let waiting = budget.view().waiting;
  try {
    return await budget.draft(async () => {
      waiting = budget.view().waiting;
      const value = work();
      made = true;
      return value;
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    const said = made ? `${unsaved}: ${reason.replace(/\.$/, '')}.` : reason;
    // A device can fail to save the changes and still hold them, until it closes: they are not to be called gone.
    const after =
      budget.view().waiting > waiting
        ? 'What was made may still go up with the next sync, with no undo batch: look at the budget before running it again.'
        : 'The budget is as it was.';
    throw new Error(`${said} ${after}`);
  }
}

/** After a command's edit: sends it up, then records `batch` to undo it. */
export async function finishWrite(ctx: AgentContext, { sidecar }: Writing, batch: UndoBatch): Promise<void> {
  sidecar.undo = [batch, ...sidecar.undo.filter((b) => b.id !== batch.id)];
  await syncAfterWrite(ctx, batch);
  await recordWrite(ctx, sidecar);
}

/** What was written, as the subject of a sentence, for a failure that leaves it in the budget. */
export interface Written {
  subject: string;
  many?: boolean;
  /** Said after it, in place of there being no undo batch. */
  after?: string;
}
const ONE: Written = { subject: 'This write' };

/** A sync that failed after an edit was made: the edit stays, on this device or in the budget. */
export class NotSentError extends Error {
  constructor(
    readonly problem: string,
    readonly waiting: boolean,
    written: Written,
  ) {
    super(`${problem} ${keptWords(written, waiting)}`);
  }
}

/** Says that a write stays though the command failed, so whoever ran it doesn't make it twice. */
export function keptWords({ subject, many, after }: Written, waiting: boolean): string {
  const [are, go, them] = many ? ['are', 'go', 'them'] : ['is', 'goes', 'it'];
  const where = waiting ? `saved on this device and ${go} up with the next sync` : 'in the budget';
  return `${subject} ${are} ${where}. Don’t make ${them} again. ${after ?? `There is no undo batch for ${them}.`}`;
}

/** Writes the sidecar once the budget has the write; a failure says that it has. */
export async function recordWrite(ctx: AgentContext, sidecar: AgentSidecar, written = ONE): Promise<void> {
  try {
    await writeSidecar(ctx, sidecar);
  } catch (e) {
    throw new Error(
      `The undo record was not saved: ${e instanceof Error ? e.message : String(e)}. ${keptWords(written, false)}`,
    );
  }
}

/**
 * Sends the edit up and fails when the budget did not take it: a receipt that desktop changed the same thing first (the
 * edit was not written, or desktop's version was kept) or that the edit was set aside. A sync that failed leaves the edit
 * waiting on this device, and the error says so (NotSentError). Callers record their undo batch and import keys only after
 * this, so a refused write leaves no record that it happened.
 */
export async function syncAfterWrite(ctx: AgentContext, batch?: UndoBatch, written = ONE): Promise<void> {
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
  if (view.status.kind === 'error' && view.status.problem)
    throw new NotSentError(problemWords(view.status.problem), view.waiting > 0, written);
  const refused = told.flatMap((r) => {
    if (r.kind === 'desktop-changed')
      return [
        `${r.count} change${r.count === 1 ? '' : 's'} not written: another device had changed the same thing since`,
      ];
    if (r.kind === 'change-lost')
      return [
        `${r.count} change${r.count === 1 ? '' : 's'} lost: another device changed the same thing at the same time, and its version was kept`,
      ];
    if (r.kind === 'not-sent') return [`“${r.label}” was set aside and waits on this device: ${r.reason}`];
    return [];
  });
  if (refused.length)
    throw new Error(
      `The budget did not take this write. ${refused.join('; ')}. Read the budget again before retrying.`,
    );
  const before = recordsBefore.get(ctx);
  if (batch && before) {
    batch.written = {};
    for (const [id, record] of ctx.budget.ledger().records())
      if (before.get(id)?.revision !== record.revision) batch.written[id] = record.held();
  }
}

export function writeReport(_dryRun: boolean, backup?: { file: string; folder: string }, batch?: string): WriteReport {
  return {
    ...(batch && { batch }),
    ...(backup && { backup }),
    ...(backup && { backupNote: `Backup: ${backup.file} in ${backup.folder}` }),
  };
}

export function makeBatch(
  ctx: AgentContext,
  command: string,
  summary: string,
  actions: UndoBatch['actions'],
): UndoBatch {
  const batch = { id: ctx.group?.batch ?? newBatchId(), at: nowIso(ctx), command, summary, actions };
  ctx.group?.steps.push(batch);
  return batch;
}
