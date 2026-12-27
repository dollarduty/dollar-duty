// Undo of a write batch: the reversing changes recorded in this device's sidecar are applied as new edits through the
// same Change and sync path, never by deleting or rewriting any .ydiff. The original batch is marked undone.
import type { Target } from '../budget/model';
import type { AgentContext } from './types';
import { readSidecar } from './sidecar';
import { backupBeforeWrite, recordWrite, syncAfterWrite, writeReport, type Written } from './write-common';
import { nowIso, requireView } from './util';

export interface UndoInput {
  batch?: string;
  dryRun?: boolean;
}

export interface UndoActionResult {
  kind: string;
  description: string;
  applied: boolean;
}

export interface UndoResult {
  summary: string;
  dryRun: boolean;
  batch: string;
  command: string;
  batchSummary: string;
  actions: UndoActionResult[];
  backup?: { file: string; folder: string };
  backupNote?: string;
}

export async function undo(ctx: AgentContext, input: UndoInput = {}): Promise<UndoResult> {
  const view = requireView(ctx);
  const sidecar = await readSidecar(ctx);
  let index = -1;
  if (input.batch !== undefined && input.batch !== '') {
    const q = input.batch;
    const exact = sidecar.undo.findIndex((b) => b.id === q);
    if (exact >= 0) index = exact;
    else {
      const prefixed = sidecar.undo.map((b, i) => ({ b, i })).filter(({ b }) => b.id.startsWith(q));
      if (prefixed.length === 1) index = prefixed[0].i;
      else if (prefixed.length > 1) throw new Error(`More than one batch starts with “${q}”: use a longer id.`);
    }
    if (index < 0) throw new Error(`Undo batch not found: ${q}`);
  } else {
    index = sidecar.undo.findIndex((b) => !b.undone);
    if (index < 0) throw new Error('Nothing to undo.');
  }
  const batch = sidecar.undo[index];
  if (batch.undone) throw new Error(`Undo batch ${batch.id} was already undone.`);
  const ordered = [...batch.actions].reverse();
  const writable = ordered.filter((a) => a.kind !== 'none');
  if (input.dryRun) {
    const lines = [
      `Dry run: would undo batch ${batch.id} (${batch.command}): ${batch.summary || batch.command}. Nothing written.`,
    ];
    for (const a of ordered) lines.push(`  ${a.description}`);
    return {
      summary: lines.join('\n'),
      dryRun: true,
      batch: batch.id,
      command: batch.command,
      batchSummary: batch.summary,
      actions: ordered.map((a) => ({ kind: a.kind, description: a.description, applied: false })),
    };
  }
  // Undo puts back what this batch replaced, so it must not run over a later edit: every record the batch wrote must
  // still hold what the batch left in it.
  const records = ctx.budget.ledger().records();
  const changedSince = Object.entries(batch.written ?? {}).filter(([id, fields]) => {
    const now = records.get(id);
    return !now || JSON.stringify(now.held()) !== JSON.stringify(fields);
  });
  if (changedSince.length)
    throw new Error(
      `Can't undo batch ${batch.id}: ${changedSince.length} thing${changedSince.length === 1 ? '' : 's'} it wrote changed since (${changedSince
        .map(([id]) => id)
        .slice(0, 5)
        .join(
          ', ',
        )}${changedSince.length > 5 ? ', …' : ''}), on another device or by a later batch. Undo later batches first, or fix it by hand.`,
    );
  // A reconcile is undone through the budget's own history, which toggles: an entry already undone stays as it is.
  for (const action of ordered)
    if (action.kind === 'engine-undo') {
      const row = ctx.budget.view().history.find((h) => h.id === action.entry);
      if (!row)
        throw new Error(
          `The budget no longer has the edit to undo: ${action.description}. Its history keeps only the latest edits.`,
        );
      if (row.undone) throw new Error(`Already undone in the budget: ${action.description}.`);
    }
  const backup = writable.length ? await backupBeforeWrite(ctx, view) : undefined;
  const targets = new Map<string, Target | null>();
  // In a draft, so an action that can't be reversed takes back the ones before it: the batch is undone whole or not at all.
  const results = await ctx.budget.draft(async () => {
    const done: UndoActionResult[] = [];
    for (const action of ordered) {
      if (action.kind === 'none') {
        done.push({ kind: action.kind, description: action.description, applied: false });
      } else if (action.kind === 'change') {
        // A category the batch added is removed only while nothing uses it; once a transaction or money is in it, undo
        // hides it instead, so nothing ends up pointing at a deleted category.
        const change =
          'deleteCategory' in action.change && ctx.budget.ledger().categoryInUse(action.change.deleteCategory)
            ? { editCategory: action.change.deleteCategory, set: { hidden: true } }
            : action.change;
        const description =
          change === action.change
            ? action.description
            : `${action.description}: hidden instead, as it holds transactions or money`;
        // The view is another one once the record changes. The history would miss a rename, which it doesn't list.
        const before = ctx.budget.view();
        const saved = ctx.budget.change(change);
        if (!saved.saved) throw new Error(`Could not apply the reverse change: ${description}`);
        done.push({ kind: action.kind, description, applied: ctx.budget.view() !== before });
      } else if (action.kind === 'engine-undo') {
        ctx.budget.undoOrRedo(action.entry);
        const row = ctx.budget.view().history.find((h) => h.id === action.entry);
        if (!row) throw new Error(`The budget no longer has the edit to undo: ${action.description}`);
        if (!row.undone)
          throw new Error(`The budget refused to undo: ${action.description}${row.blocked ? ` (${row.blocked})` : ''}`);
        done.push({ kind: action.kind, description: action.description, applied: true });
      } else {
        // The last one reached is the target the category had before the batch.
        targets.set(action.categoryId, action.target);
        done.push({ kind: action.kind, description: action.description, applied: true });
      }
    }
    // Last, once every change has worked; if it fails, the draft goes too.
    if (targets.size) await ctx.budget.setTargets(Object.fromEntries(targets));
    return done;
  });
  const at = nowIso(ctx);
  batch.undone = true;
  batch.undoneAt = at;
  sidecar.undo[index] = batch;
  // Rows this batch imported are gone again: the same statement rows may be imported anew.
  for (const [key, record] of Object.entries(sidecar.imports))
    if (record.batch === batch.id) delete sidecar.imports[key];
  const written: Written = { subject: 'The undo', after: `Batch ${batch.id} is still listed as not undone.` };
  if (writable.length) await syncAfterWrite(ctx, undefined, written);
  await recordWrite(ctx, sidecar, written);
  const lines = [
    `Undid batch ${batch.id} (${batch.command})${batch.summary ? `: ${batch.summary}` : ''}`,
    ...results.map((r) => `  ${r.applied ? '✓' : '–'} ${r.description}${r.applied ? '' : ' (not applied)'}`),
    ...(backup ? [`Backup: ${backup.file} in ${backup.folder}`] : []),
  ];
  return {
    summary: lines.join('\n'),
    dryRun: false,
    batch: batch.id,
    command: batch.command,
    batchSummary: batch.summary,
    actions: results,
    ...(backup ? writeReport(false, backup) : {}),
  };
}
