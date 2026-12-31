// Covering overspending in one month from leftovers: money moves from categories that have some left over and spent some of
// it this month into the overspent ones, so Available to Budget is not touched (cover.ts takes it from there instead). A
// category with a target, one that spent nothing this month, and debt are never taken from: they are listed, not touched.
// Every move is a budget change (budget-write.ts), so the run is one backup, one undo batch, all or none (write-group.ts).
import { roundAmount } from '../budget/model';
import type { BudgetView } from '../budget/session';
import { moveMoney } from './budget-write';
import type { AgentContext, WriteReport } from './types';
import { allCategories, requireView } from './util';
import { writeGroup } from './write-group';

/** A move of leftover money from one category to another, as the budget records it. */
export interface LeftoverMove {
  month: string;
  fromId: string;
  from: string;
  toId: string;
  to: string;
  amount: number;
}

/** Overspending that no leftover covered. */
export interface Uncovered {
  categoryId: string;
  category: string;
  amount: number;
}

/** Positive Available that was left alone, and why: it has a target, or nothing was spent from it this month. */
export interface OtherLeftover {
  categoryId: string;
  category: string;
  available: number;
  reason: 'target' | 'no-spending';
}

/** An overspent category covered by the moves: `overspent` is what they covered, not all it was short by. */
export interface Covered {
  month: string;
  categoryId: string;
  category: string;
  overspent: number;
  budgetedBefore: number;
  budgetedAfter: number;
}

/** Overspent debt, left alone. */
export interface SkippedDebt {
  month: string;
  category: string;
  available: number;
}

/** An overspent category: what it is still short by, positive. */
interface Need {
  categoryId: string;
  category: string;
  amount: number;
}
/** A category whose leftover may pay for overspending: what is left of it, which each move takes down. */
interface Source {
  categoryId: string;
  category: string;
  left: number;
}
/** One move to make, before it has a month. */
type Take = Omit<LeftoverMove, 'month'>;

export interface LeftoverPlan {
  needs: Need[];
  /** Largest leftover first, ties in the budget's order. */
  sources: Source[];
  others: OtherLeftover[];
  skippedDebt: SkippedDebt[];
}

/** A move made, with what its receiving category had before and has after it. */
interface Applied {
  move: LeftoverMove;
  budgetedBefore: number;
  budgetedAfter: number;
}

const monthCells = (view: BudgetView, month: string) => view.months.find((m) => m.month === month)?.categories ?? {};

/** The categories of the debt groups (Pre-YNAB Debt): the budget marks the group, not each category. */
const debtGroupIds = (view: BudgetView): Set<string> =>
  new Set(view.groups.filter((g) => g.debt).flatMap((g) => g.categories.map((c) => c.id)));

/** Why a category with money left over is not taken from, if it is not: a target, or no spending this month. */
function reasonToLeaveAlone(
  view: BudgetView,
  categoryId: string,
  activity: number,
): OtherLeftover['reason'] | undefined {
  if (view.targets[categoryId]) return 'target';
  return view.currency.sign(activity) < 0 ? undefined : 'no-spending';
}

/** What is overspent (budget order, debt set aside), and which leftovers may pay for it (largest first). */
export function planLeftovers(view: BudgetView, month: string, isDebt: (categoryId: string) => boolean): LeftoverPlan {
  const cells = monthCells(view, month);
  const { sign, digits } = view.currency;
  const plan: LeftoverPlan = { needs: [], sources: [], others: [], skippedDebt: [] };
  for (const c of allCategories(view)) {
    if (c.income) continue;
    const [, , available] = cells[c.id] ?? [0, 0, 0];
    if (sign(available) >= 0) continue;
    if (isDebt(c.id)) plan.skippedDebt.push({ month, category: c.name, available });
    else plan.needs.push({ categoryId: c.id, category: c.name, amount: roundAmount(-available, digits) });
  }
  for (const c of view.categories) {
    if (c.income || isDebt(c.id)) continue;
    const [, activity, available] = cells[c.id] ?? [0, 0, 0];
    if (sign(available) <= 0) continue;
    const reason = reasonToLeaveAlone(view, c.id, activity);
    if (reason)
      plan.others.push({ categoryId: c.id, category: c.name, available: roundAmount(available, digits), reason });
    else plan.sources.push({ categoryId: c.id, category: c.name, left: roundAmount(available, digits) });
  }
  // Sorts are stable, so a tie keeps the budget's order.
  plan.sources.sort((a, b) => b.left - a.left);
  plan.others.sort((a, b) => b.available - a.available);
  return plan;
}

/** The moves that cover each need from the sources in order, and what no source could cover. Never takes more than is left. */
export function allocate(needs: Need[], sources: Source[], digits: number): { takes: Take[]; uncovered: Uncovered[] } {
  const pool = sources.map((s) => ({ ...s }));
  const takes: Take[] = [];
  const uncovered: Uncovered[] = [];
  for (const need of needs) {
    let owed = need.amount;
    for (const source of pool) {
      if (owed <= 0) break;
      const amount = roundAmount(Math.min(source.left, owed), digits);
      if (amount <= 0) continue;
      takes.push({
        fromId: source.categoryId,
        from: source.category,
        toId: need.categoryId,
        to: need.category,
        amount,
      });
      source.left = roundAmount(source.left - amount, digits);
      owed = roundAmount(owed - amount, digits);
    }
    if (owed > 0) uncovered.push({ categoryId: need.categoryId, category: need.category, amount: owed });
  }
  return { takes, uncovered };
}

/** Makes each move in the budget's draft, in order, reading what the receiving category has after each. */
async function applyTakes(ctx: AgentContext, month: string, takes: Take[]): Promise<Applied[]> {
  const format = requireView(ctx).currency.format;
  const applied: Applied[] = [];
  for (const take of takes) {
    const done = await moveMoney(ctx, { month, from: take.fromId, to: take.toId, amount: take.amount });
    if (!done.changed)
      throw new Error(`The budget did not move ${format(take.amount)} from ${take.from} to ${take.to} in ${month}.`);
    applied.push({ move: { month, ...take }, budgetedBefore: done.to.before, budgetedAfter: done.to.after });
  }
  return applied;
}

/** What each overspent category got, as one entry: `overspent` is what the moves covered, not all it was short by. */
export function coveredOf(applied: Applied[], digits: number): Covered[] {
  const byCategory = new Map<string, Covered>();
  for (const { move, budgetedBefore, budgetedAfter } of applied) {
    const so = byCategory.get(move.toId);
    if (so) {
      so.overspent = roundAmount(so.overspent + move.amount, digits);
      so.budgetedAfter = budgetedAfter;
    } else {
      byCategory.set(move.toId, {
        month: move.month,
        categoryId: move.toId,
        category: move.to,
        overspent: move.amount,
        budgetedBefore,
        budgetedAfter,
      });
    }
  }
  return [...byCategory.values()];
}

interface Moved {
  plan: LeftoverPlan;
  applied: Applied[];
  uncovered: Uncovered[];
  availableToBudget: number;
}

/** The writes, inside the group's draft: the plan is worked out from the budget as it is before the first move. */
async function coverByMoves(group: AgentContext, month: string, debt: ReadonlySet<string>): Promise<Moved> {
  const view = requireView(group);
  const isDebt = (categoryId: string) => debt.has(categoryId) || debtGroupIds(view).has(categoryId);
  const plan = planLeftovers(view, month, isDebt);
  const { takes, uncovered } = allocate(plan.needs, plan.sources, view.currency.digits);
  const applied = await applyTakes(group, month, takes);
  const availableToBudget = requireView(group).months.find((m) => m.month === month)?.availableToBudget ?? 0;
  return { plan, applied, uncovered, availableToBudget };
}

interface LeftoverWords {
  month: string;
  dryRun: boolean;
  moves: LeftoverMove[];
  total: number;
  uncovered: Uncovered[];
  others: OtherLeftover[];
  skippedDebt: SkippedDebt[];
  availableToBudget: number;
  backupNote?: string;
  format: (amount: number) => string;
}

const REASON_WORDS: Record<OtherLeftover['reason'], string> = {
  target: 'it has a target',
  'no-spending': 'nothing was spent from it this month',
};

function headline(w: LeftoverWords): string {
  if (w.moves.length)
    return `${w.dryRun ? 'Dry run: would cover' : 'Covered'} ${w.format(w.total)} of overspending in ${w.month} from leftovers:`;
  if (w.uncovered.length) return `No leftover covers the overspending in ${w.month}. Nothing changed.`;
  if (w.skippedDebt.length) return `Nothing to cover in ${w.month} but the debt listed below. Nothing changed.`;
  return `Nothing is overspent in ${w.month}. Nothing changed.`;
}

/** What the command says: each move, what is still overspent, and what was left alone, clearly not touched. */
export function leftoverLines(w: LeftoverWords): string[] {
  const f = w.format;
  return [
    headline(w),
    ...w.moves.map((m) => `  Move ${f(m.amount)} from ${m.from} to ${m.to}`),
    ...(w.uncovered.length
      ? [`Still overspent, not covered: ${w.uncovered.map((u) => `${u.category} ${f(u.amount)}`).join(', ')}.`]
      : []),
    ...(w.skippedDebt.length
      ? [`Left alone, as debt the accounts came with: ${[...new Set(w.skippedDebt.map((s) => s.category))].join(', ')}`]
      : []),
    ...(w.others.length
      ? [
          `Other leftovers, not touched: ${w.others.map((o) => `${o.category} ${f(o.available)} (${REASON_WORDS[o.reason]})`).join(', ')}. Move from them with move-money, if you choose.`,
        ]
      : []),
    ...(w.moves.length ? [`${w.month} then has ${f(w.availableToBudget)} available to budget.`] : []),
    ...(w.dryRun && w.moves.length ? ['Nothing written.'] : []),
    ...(w.backupNote ? [w.backupNote] : []),
  ];
}

/** What covering from leftovers did, as cover.ts reports it. */
export interface LeftoverRun extends WriteReport {
  summary: string;
  changed: boolean;
  covered: Covered[];
  total: number;
  skippedDebt: SkippedDebt[];
  availableToBudget: number;
  moves: LeftoverMove[];
  uncovered: Uncovered[];
  otherLeftovers: OtherLeftover[];
}

/** Covers the overspending of one month from leftovers, as one write: a dry run makes it and drops it. */
export async function coverFromLeftovers(
  ctx: AgentContext,
  month: string,
  debt: ReadonlySet<string>,
  dryRun?: boolean,
): Promise<LeftoverRun> {
  const { value, steps, ...report } = await writeGroup(
    ctx,
    {
      command: 'cover-spending',
      dryRun,
      summary: (s) => `Covered overspending in ${month} from leftovers: ${s.length} move${s.length === 1 ? '' : 's'}`,
    },
    (group) => coverByMoves(group, month, debt),
  );
  const { digits, format } = requireView(ctx).currency;
  const covered = coveredOf(value.applied, digits);
  const total = roundAmount(
    covered.reduce((sum, c) => sum + c.overspent, 0),
    digits,
  );
  const moves = value.applied.map((a) => a.move);
  const summary = leftoverLines({
    month,
    dryRun: Boolean(dryRun),
    moves,
    total,
    uncovered: value.uncovered,
    others: value.plan.others,
    skippedDebt: value.plan.skippedDebt,
    availableToBudget: value.availableToBudget,
    backupNote: report.backupNote,
    format,
  }).join('\n');
  return {
    ...report,
    summary,
    changed: steps.length > 0,
    covered,
    total,
    skippedDebt: value.plan.skippedDebt,
    availableToBudget: value.availableToBudget,
    moves,
    uncovered: value.uncovered,
    otherLeftovers: value.plan.others,
  };
}
