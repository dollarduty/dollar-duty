// Setting a category's target through engine/edit's target form and the session's setTarget path (the targets sidecar,
// never YNAB 4's files), with an undo action that restores the previous target the same way.
import type { Target } from '../budget/model';
import { describeTarget } from '../budget/plan';
import { type TargetEvery, formOf, onPad, targetOf } from '../edit';
import type { AgentContext, UndoAction } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { backupBeforeWrite, makeBatch, syncAfterWrite, writeReport } from './write-common';
import { requireView, resolveCategory } from './util';

export interface SetTargetInput {
  category: string;
  every?: string;
  amount?: string | number;
  due?: string;
  weekday?: string | number;
  months?: string | number;
  /** true = "Set aside another" (whole), false = "Refill up to". */
  whole?: boolean;
  remove?: boolean;
  dryRun?: boolean;
}

export interface SetTargetResult {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  category: { id: string; name: string };
  before: Target | null;
  after: Target | null;
  description: string;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

const EVERY_ALIASES: Record<string, TargetEvery> = {
  week: 'week',
  weekly: 'week',
  month: 'month',
  monthly: 'month',
  months: 'months',
  year: 'year',
  yearly: 'year',
  once: 'once',
  balance: 'balance',
  save: 'save',
  debt: 'debt',
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function parseWeekday(raw: string | number | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 0 || raw > 6) throw new Error('weekday must be 0 (Sunday) to 6 (Saturday).');
    return raw;
  }
  const text = raw.trim().toLowerCase();
  if (/^[0-6]$/.test(text)) return Number(text);
  const index = WEEKDAYS.indexOf(text);
  if (index < 0) throw new Error(`Invalid weekday: ${raw} (use 0-6 or a weekday name).`);
  return index;
}

function parseEvery(raw: string | undefined, fallback: TargetEvery): TargetEvery {
  if (raw === undefined || raw === '') return fallback;
  const every = EVERY_ALIASES[raw.trim().toLowerCase()];
  if (!every) throw new Error(`Invalid --every: ${raw} (use week, month, months, year, once, balance, save or debt).`);
  return every;
}

function targetText(t: Target | null, category: string, format: (n: number) => string): string {
  return t ? describeTarget(t, format, (m) => m) : `No target on ${category}`;
}

export async function setTarget(ctx: AgentContext, input: SetTargetInput): Promise<SetTargetResult> {
  const view = requireView(ctx);
  const category = resolveCategory(view, input.category);
  const before = ctx.group?.targets.has(category.id)
    ? (ctx.group.targets.get(category.id) ?? null)
    : (view.targets[category.id] ?? null);
  const f = view.currency.format;
  const currency = onPad(view.currency);
  let after: Target | null = null;
  if (!input.remove) {
    const base = formOf(before ?? undefined, currency);
    // An amount given for a card's payoff, which has none, asks for that balance.
    const every = parseEvery(input.every, base.every === 'payoff' ? 'balance' : base.every);
    if (input.amount === undefined || String(input.amount).trim() === '')
      throw new Error('A target needs --amount (or pass --remove to clear it).');
    const form = {
      every,
      amount: String(input.amount),
      weekday: parseWeekday(input.weekday, base.weekday),
      due: input.due ?? base.due,
      // The day goes with its month: another month given has none.
      day: input.due === undefined || input.due === base.due ? base.day : null,
      months: input.months === undefined ? base.months : Number(input.months),
      whole: input.whole ?? base.whole,
    };
    if (!Number.isFinite(form.months)) throw new Error('months must be a number.');
    const made = targetOf(form, before ?? undefined, view.today, currency);
    if ('problem' in made) throw new Error(made.problem);
    after = made;
  }
  const changed = JSON.stringify(before) !== JSON.stringify(after);
  if (!changed) {
    return {
      summary: `${category.name}: target is unchanged (${targetText(after, category.name, f)}).`,
      dryRun: Boolean(input.dryRun),
      changed: false,
      category: { id: category.id, name: category.name },
      before,
      after,
      description: targetText(after, category.name, f),
    };
  }
  if (input.dryRun) {
    return {
      summary: `Dry run: would set ${category.name}'s target from “${targetText(before, category.name, f)}” to “${targetText(after, category.name, f)}”. Nothing written.`,
      dryRun: true,
      changed: true,
      category: { id: category.id, name: category.name },
      before,
      after,
      description: targetText(after, category.name, f),
    };
  }
  const backup = await backupBeforeWrite(ctx, view);
  if (ctx.group) ctx.group.targets.set(category.id, after);
  else await ctx.budget.setTarget(category.id, after);
  const actions: UndoAction[] = [
    {
      kind: 'target',
      categoryId: category.id,
      target: before,
      description: `Restore ${category.name}'s target to ${targetText(before, category.name, f)}`,
    },
  ];
  const summary = [
    `${category.name}: target set to “${targetText(after, category.name, f)}”`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  const batch = makeBatch(ctx, 'set-target', `Set ${category.name}'s target`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary,
    dryRun: false,
    changed: true,
    category: { id: category.id, name: category.name },
    before,
    after,
    description: targetText(after, category.name, f),
    ...writeReport(false, backup, batch.id),
  };
}
