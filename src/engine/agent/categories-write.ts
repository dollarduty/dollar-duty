// Category, group and payee management through the budget's existing Change path. There is no category delete command
// on purpose: hide-category keeps the category and its transactions.
import { categoryNameProblem, type Change, payeeNameProblem } from '../budget/changes';
import { PRE_YNAB_DEBT_MASTER } from '../core';
import type { AgentContext, UndoAction } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { backupBeforeWrite, madeSince, makeBatch, syncAfterWrite, writeReport } from './write-common';
import { requireView, resolveCategory, resolvePayee } from './util';

export interface CreateGroupInput {
  name: string;
  dryRun?: boolean;
}

export interface CreateCategoryInput {
  group: string;
  name: string;
  dryRun?: boolean;
}

export interface HideCategoryInput {
  category: string;
  dryRun?: boolean;
}

export interface RenameCategoryInput {
  category: string;
  name: string;
  dryRun?: boolean;
}

export interface RenameGroupInput {
  group: string;
  name: string;
  dryRun?: boolean;
}

export interface RenamePayeeInput {
  old: string;
  new: string;
  dryRun?: boolean;
}

export interface ManageResult {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  id?: string;
  name?: string;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
  transactions?: number;
  combinedInto?: string;
}

export async function createGroup(ctx: AgentContext, input: CreateGroupInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const before = ctx.budget.ledger();
  const name = String(input.name ?? '').trim();
  const problem = categoryNameProblem(name, true);
  if (problem) throw new Error(problem);
  if (before.groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`A group named “${name}” already exists.`);
  }
  if (input.dryRun)
    return { summary: `Dry run: would create group “${name}”. Nothing written.`, dryRun: true, changed: true, name };
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ addGroup: { name } });
  if (!saved.saved) throw new Error(`Group “${name}” was not saved.`);
  const created = madeSince(ctx, before)
    .map(ctx.budget.ledger().group)
    .find((g) => g?.name.toLowerCase() === name.toLowerCase());
  if (!created || ctx.budget.view().history[0]?.id === beforeHistory)
    throw new Error(`The group “${name}” was not created (the budget refused it).`);
  const actions: UndoAction[] = [
    { kind: 'change', change: { deleteGroup: created.id }, description: `Remove added group “${name}”` },
  ];
  const summary = [`Created group “${name}” [${created.id}]`, `Backup: ${backup.file} in ${backup.folder}`].join('\n');
  const batch = makeBatch(ctx, 'create-group', `Created group “${name}”`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return { summary, dryRun: false, changed: true, id: created.id, name, ...writeReport(false, backup, batch.id) };
}

function findGroup(view: ReturnType<typeof requireView>, query: string) {
  const q = query.trim();
  if (!q) throw new Error('Which group?');
  const groups = view.groups;
  const byId = groups.find((g) => g.id === q);
  if (byId) return byId;
  const matches = groups.filter((g) => g.name.toLowerCase() === q.toLowerCase());
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`More than one group is called “${q}”: use its id.`);
  throw new Error(`Group not found: ${q}`);
}

export async function createCategory(ctx: AgentContext, input: CreateCategoryInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const before = ctx.budget.ledger();
  const group = findGroup(view, input.group);
  const name = String(input.name ?? '').trim();
  const problem = categoryNameProblem(name, false);
  if (problem) throw new Error(problem);
  if (group.categories.some((c) => c.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`“${group.name}” already has a category called “${name}”.`);
  if (input.dryRun)
    return {
      summary: `Dry run: would create category “${group.name}: ${name}”. Nothing written.`,
      dryRun: true,
      changed: true,
      name,
    };
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ addCategory: { name, masterId: group.id } });
  if (!saved.saved) throw new Error(`Category “${name}” was not saved.`);
  const created = madeSince(ctx, before)
    .map(ctx.budget.ledger().category)
    .find((c) => c?.groupId === group.id && c.name.toLowerCase() === name.toLowerCase());
  if (!created || ctx.budget.view().history[0]?.id === beforeHistory)
    throw new Error(`The category “${group.name}: ${name}” was not created (the budget refused it).`);
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: { deleteCategory: created.id },
      description: `Remove added category “${group.name}: ${name}”`,
    },
  ];
  const summary = [
    `Created category “${group.name}: ${name}” [${created.id}]`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'create-category', `Created category “${group.name}: ${name}”`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return { summary, dryRun: false, changed: true, id: created.id, name, ...writeReport(false, backup, batch.id) };
}

export async function hideCategory(ctx: AgentContext, input: HideCategoryInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const category = resolveCategory(view, input.category);
  if (view.hiddenCategories.some((c) => c.id === category.id)) {
    return {
      summary: `Category “${category.name}” is already hidden. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      id: category.id,
      name: category.name,
    };
  }
  if (!ctx.budget.ledger().category(category.id)) throw new Error(`Category not found: ${category.name}`);
  if (input.dryRun) {
    return {
      summary: `Dry run: would hide category “${category.name}” (its transactions stay in the budget). Nothing written.`,
      dryRun: true,
      changed: true,
      id: category.id,
      name: category.name,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ editCategory: category.id, set: { hidden: true } });
  if (!saved.saved) throw new Error(`Category “${category.name}” was not hidden.`);
  const after = ctx.budget.ledger();
  if (!after.category(category.id)?.hidden || ctx.budget.view().history[0]?.id === beforeHistory) {
    throw new Error(`The category “${category.name}” was not hidden (the budget refused it).`);
  }
  const count = after.transactions.filter(
    (r) => r.categoryId === category.id || r.lines.some((l) => l.categoryId === category.id),
  ).length;
  const actions: UndoAction[] = [
    {
      kind: 'change',
      change: { editCategory: category.id, set: { hidden: false } },
      description: `Show category “${category.name}” again`,
    },
  ];
  const summary = [
    `Hid category “${category.name}” [${category.id}]; its ${count} transaction${count === 1 ? '' : 's'} stay in the budget.`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'hide-category', `Hid category ${category.name}`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    changed: true,
    id: category.id,
    name: category.name,
    transactions: count,
    ...writeReport(false, backup, batch.id),
  };
}

/** Makes one change that `made` then finds in the budget, recorded as one undo batch: the shared end of the commands below. */
async function saveOne(
  ctx: AgentContext,
  o: {
    command: string;
    id: string;
    name: string;
    change: Change;
    made: () => boolean;
    refused: string;
    summary: string;
    actions: UndoAction[];
  },
): Promise<ManageResult> {
  const backup = await backupBeforeWrite(ctx, requireView(ctx));
  if (!ctx.budget.change(o.change).saved || !o.made()) throw new Error(o.refused);
  const batch = makeBatch(ctx, o.command, o.summary, o.actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary: `${o.summary} [${o.id}]\nBackup: ${backup.file} in ${backup.folder}`,
    dryRun: false,
    changed: true,
    id: o.id,
    name: o.name,
    ...writeReport(false, backup, batch.id),
  };
}

export async function unhideCategory(ctx: AgentContext, input: HideCategoryInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const category = resolveCategory(view, input.category);
  if (!view.hiddenCategories.some((c) => c.id === category.id)) {
    return {
      summary: `Category “${category.name}” is not hidden. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      id: category.id,
      name: category.name,
    };
  }
  if (input.dryRun)
    return {
      summary: `Dry run: would show category “${category.name}” again. Nothing written.`,
      dryRun: true,
      changed: true,
      id: category.id,
      name: category.name,
    };
  const groupsBefore = new Set(view.groups.map((g) => g.id));
  const placed = () => ctx.budget.ledger().category(category.id);
  const actions: UndoAction[] = [];
  const result = await saveOne(ctx, {
    command: 'unhide-category',
    id: category.id,
    name: category.name,
    change: { editCategory: category.id, set: { hidden: false } },
    made: () => {
      const now = placed();
      if (!now || now.hidden) return false;
      // A group that was hidden with its categories comes back with the first of them, so undo takes it away again.
      const group = now.groupId;
      if (!groupsBefore.has(group))
        actions.push({ kind: 'change', change: { deleteGroup: group }, description: 'Hide its group again' });
      actions.push({
        kind: 'change',
        change: { editCategory: category.id, set: { hidden: true } },
        description: `Hide category “${category.name}” again`,
      });
      return true;
    },
    refused: `The category “${category.name}” can’t be shown again here: its group is gone, or already has a category of that name (rename that one first).`,
    summary: `Showed category “${category.name}” again`,
    actions,
  });
  return { ...result, name: placed()?.name ?? category.name };
}

export async function renameCategory(ctx: AgentContext, input: RenameCategoryInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const category = resolveCategory(view, input.category);
  const name = String(input.name ?? '').trim();
  const problem = categoryNameProblem(name, false);
  if (problem) throw new Error(problem);
  if (category.income)
    throw new Error(`“${category.name}” is one of the budget’s own categories and can’t be renamed.`);
  if (view.hiddenCategories.some((c) => c.id === category.id))
    throw new Error(`“${category.name}” is hidden: show it first (unhide-category), then rename it.`);
  const group = view.groups.find((g) => g.categories.some((c) => c.id === category.id));
  if (group?.debt)
    throw new Error(`“${category.name}” follows its account’s name: rename the account (rename-account).`);
  const same = { id: category.id, name: category.name };
  if (category.name === name)
    return {
      summary: `Category “${name}” is already called that. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      ...same,
    };
  if (group?.categories.some((c) => c.id !== category.id && c.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`“${group.name}” already has a category called “${name}”.`);
  if (input.dryRun)
    return {
      summary: `Dry run: would rename category “${category.name}” to “${name}”. Nothing written.`,
      dryRun: true,
      changed: true,
      ...same,
    };
  return saveOne(ctx, {
    command: 'rename-category',
    id: category.id,
    name,
    change: { editCategory: category.id, set: { name } },
    made: () => ctx.budget.ledger().category(category.id)?.name === name,
    refused: `The category “${category.name}” was not renamed (the budget refused it).`,
    summary: `Renamed category “${category.name}” to “${name}”`,
    actions: [
      {
        kind: 'change',
        change: { editCategory: category.id, set: { name: category.name } },
        description: `Rename category “${name}” back to “${category.name}”`,
      },
    ],
  });
}

export async function renameGroup(ctx: AgentContext, input: RenameGroupInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const group = findGroup(view, String(input.group ?? ''));
  const name = String(input.name ?? '').trim();
  const problem = categoryNameProblem(name, true);
  if (problem) throw new Error(problem);
  if (group.id === PRE_YNAB_DEBT_MASTER)
    throw new Error(`“${group.name}” is the budget’s own group and can’t be renamed.`);
  const same = { id: group.id, name: group.name };
  if (group.name === name)
    return {
      summary: `Group “${name}” is already called that. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      ...same,
    };
  if (view.groups.some((g) => g.id !== group.id && g.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`A group named “${name}” already exists.`);
  if (input.dryRun)
    return {
      summary: `Dry run: would rename group “${group.name}” to “${name}”. Nothing written.`,
      dryRun: true,
      changed: true,
      ...same,
    };
  return saveOne(ctx, {
    command: 'rename-group',
    id: group.id,
    name,
    change: { editGroup: group.id, set: { name } },
    made: () => ctx.budget.ledger().group(group.id)?.name === name,
    refused: `The group “${group.name}” was not renamed (the budget refused it).`,
    summary: `Renamed group “${group.name}” to “${name}”`,
    actions: [
      {
        kind: 'change',
        change: { editGroup: group.id, set: { name: group.name } },
        description: `Rename group “${name}” back to “${group.name}”`,
      },
    ],
  });
}

export async function renamePayee(ctx: AgentContext, input: RenamePayeeInput): Promise<ManageResult> {
  const view = requireView(ctx);
  const before = ctx.budget.ledger();
  const old = resolvePayee(before, input.old, { mustExist: true });
  if (!old) throw new Error(`Payee not found: ${input.old}`);
  const newName = String(input.new ?? '').trim();
  const problem = payeeNameProblem(newName);
  if (problem) throw new Error(problem);
  if (newName === old.name)
    return {
      summary: `Payee “${old.name}” is already called that. Nothing changed.`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      id: old.id,
      name: old.name,
    };
  const target = before.payees.find(
    (p) => p.id !== old.id && !p.transfer && p.name.toLowerCase() === newName.toLowerCase(),
  );
  if (input.dryRun) {
    return {
      summary: `${target ? `Dry run: would combine payee “${old.name}” into “${target.name}”` : `Dry run: would rename payee “${old.name}” to “${newName}”`}. Nothing written.`,
      dryRun: true,
      changed: true,
      id: old.id,
      name: newName,
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  const beforeHistory = ctx.budget.view().history[0]?.id;
  const saved = ctx.budget.change({ renamePayee: old.id, name: newName });
  if (!saved.saved) throw new Error(`Payee “${old.name}” was not renamed.`);
  const ledger = ctx.budget.ledger();
  const after = ledger.payee(old.id);
  if (ctx.budget.view().history[0]?.id === beforeHistory)
    throw new Error(`Payee “${old.name}” was not changed (the budget refused it).`);
  const combined = !after;
  const combinedInto = combined
    ? ledger.payees.find((p) => p.name.toLowerCase() === newName.toLowerCase())?.id
    : undefined;
  if (after && after.name !== newName) throw new Error(`Payee “${old.name}” was not renamed.`);
  const actions: UndoAction[] = combined
    ? [{ kind: 'none', description: `“${old.name}” was combined into another payee and can’t be split again` }]
    : [
        {
          kind: 'change',
          change: { renamePayee: old.id, name: old.name },
          description: `Rename payee “${newName}” back to “${old.name}”`,
        },
      ];
  const summary = [
    combined
      ? `Combined payee “${old.name}” into “${newName}” [${combinedInto ?? ''}]`
      : `Renamed payee “${old.name}” to “${newName}” [${old.id}]`,
    ...(combined ? ['Note: combining a payee can’t be undone; hide it instead next time.'] : []),
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(
    ctx,
    'rename-payee',
    combined ? `Combined payee ${old.name} into ${newName}` : `Renamed payee ${old.name} to ${newName}`,
    actions,
  );
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    changed: true,
    id: old.id,
    name: newName,
    ...(combinedInto && { combinedInto }),
    ...writeReport(false, backup, batch.id),
  };
}
