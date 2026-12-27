// Several writes made as one: one backup, one sync and one undo batch for all of them, instead of one each. They are
// made in the budget's draft, so a write that fails takes back the ones before it and nothing reaches
// the budget; a dry run is the same draft, dropped at the end.
import type { Target } from '../budget/model';
import { importsOfOtherDevices, readSidecar, writeSidecar } from './sidecar';
import type { AgentContext, UndoBatch, WriteGroup, WriteReport } from './types';
import { newBatchId, nowIso, requireView } from './util';
import { noteRecords, syncAfterWrite, writeReport } from './write-common';

export interface GroupResult<T> extends WriteReport {
  value: T;
  /** What each write that changed something did, in order. */
  steps: UndoBatch[];
}

export interface GroupOptions {
  command: string;
  dryRun?: boolean;
  /** The undo batch's own line, from what the writes did. */
  summary(steps: UndoBatch[]): string;
}

/** Runs `work`, whose agent writes on the context it is given are made as one. Within another group, they join that one. */
export async function writeGroup<T>(
  ctx: AgentContext,
  options: GroupOptions,
  work: (ctx: AgentContext) => Promise<T>,
): Promise<GroupResult<T>> {
  if (ctx.group) {
    const from = ctx.group.steps.length;
    const value = await work(ctx);
    return { value, steps: ctx.group.steps.slice(from) };
  }
  requireView(ctx);
  const sidecar = await readSidecar(ctx);
  const undoBefore = sidecar.undo;
  const group: WriteGroup = {
    batch: newBatchId(),
    sidecar,
    othersImports: await importsOfOtherDevices(ctx),
    steps: [],
    targets: new Map(),
  };
  noteRecords(ctx);
  const { value, backup } = await ctx.budget.draft(async () => {
    const made = await work({ ...ctx, group });
    // The backup is of the budget as last synced, without the draft. Made only once every write has worked.
    return { value: made, backup: options.dryRun || !group.steps.length ? undefined : await ctx.budget.backupNow() };
  }, !options.dryRun);
  const { steps } = group;
  if (options.dryRun || !steps.length || !backup) return { value, steps };

  const batch: UndoBatch = {
    id: group.batch,
    at: nowIso(ctx),
    command: options.command,
    summary: options.summary(steps),
    actions: steps.flatMap((s) => s.actions),
  };
  try {
    await syncAfterWrite(ctx, batch);
  } catch (e) {
    throw new Error(
      `${e instanceof Error ? e.message : String(e)} This was one of ${steps.length} changes made together: the others may be in the budget, or go up with the next command, and there is no undo batch for them. Look before running it again. Backup from before: ${backup.file} in ${backup.folder}`,
    );
  }
  let targetsFailed: unknown;
  if (group.targets.size) {
    try {
      await ctx.budget.setTargets(Object.fromEntries(group.targets) as Record<string, Target | null>);
    } catch (e) {
      targetsFailed = e;
      batch.actions = batch.actions.filter((a) => a.kind !== 'target');
    }
  }
  sidecar.undo = [batch, ...undoBefore];
  await writeSidecar(ctx, sidecar);
  if (targetsFailed)
    throw new Error(
      `Everything but the ${group.targets.size} target${group.targets.size === 1 ? '' : 's'} was written, as undo batch ${batch.id}. The targets were not: ${targetsFailed instanceof Error ? targetsFailed.message : String(targetsFailed)} Send only the set-target steps again.`,
    );
  return { value, steps, ...writeReport(false, backup, batch.id) };
}
