// Covering overspending over a run of months: each overspent category is budgeted just what brings it to 0, month by
// month from the first, since what a month is covered with changes what the next one starts from. For a budget begun by
// importing past months, whose spending had nothing budgeted for it.
import { preYnabDebtCategoryId } from '../core';
import { roundAmount } from '../budget/model';
import type { BudgetView } from '../budget/session';
import { assign } from './budget-write';
import { coverFromLeftovers, type LeftoverMove, type OtherLeftover, type Uncovered } from './cover-leftovers';
import type { AgentContext, WriteReport } from './types';
import { allCategories, parseMonth, requireView } from './util';
import { writeGroup } from './write-group';

export interface CoverSpendingInput {
  from: string;
  /** The last month covered; this month by default. With `leftovers`, one month only: `from`, which this may name too. */
  to?: string;
  dryRun?: boolean;
  /** Cover from other categories' leftovers in that month, not from Available to Budget (cover-leftovers.ts). */
  leftovers?: boolean;
}

export interface CoverSpendingResult extends WriteReport {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  from: string;
  to: string;
  /** Per overspent category covered. Without `leftovers`, all it was short by; with it, what the moves covered. */
  covered: {
    month: string;
    categoryId: string;
    category: string;
    overspent: number;
    budgetedBefore: number;
    budgetedAfter: number;
  }[];
  /** What was actually covered: the sum of `covered`. */
  total: number;
  /** Overspent categories left alone: what an account already owed when it was added is a debt, not spending. */
  skippedDebt: { month: string; category: string; available: number }[];
  /** Available to Budget in the last month covered, afterwards. */
  availableToBudget: number;
  /** With `leftovers`: the moves made, in order. */
  moves?: LeftoverMove[];
  /** With `leftovers`: overspending that no leftover covered. */
  uncovered?: Uncovered[];
  /** With `leftovers`: positive Available left alone, and why; not moved by this command. */
  otherLeftovers?: OtherLeftover[];
}

/** The months covered. With `leftovers` that is one: `from`, which `to` may only repeat or leave out. */
function monthsOf(view: BudgetView, input: CoverSpendingInput): { from: string; to: string } {
  const from = parseMonth(input.from);
  if (input.leftovers) {
    const to = input.to === undefined ? from : parseMonth(input.to);
    if (to !== from)
      throw new Error(
        `--leftovers covers one month, --from ${from}: --to ${to} is another. Leave out --to, or give ${from}.`,
      );
    return { from, to };
  }
  const to = input.to === undefined ? view.today.slice(0, 7) : parseMonth(input.to);
  if (from > to) throw new Error(`--from ${from} is after --to ${to}.`);
  return { from, to };
}

/** The debt an account came with has a category per account (Pre-YNAB Debt; on new YNAB's rules, the card payments). */
const accountDebt = (view: BudgetView) =>
  new Set([...view.accounts, ...view.hiddenAccounts].map((a) => preYnabDebtCategoryId(a.id)));

export async function coverSpending(ctx: AgentContext, input: CoverSpendingInput): Promise<CoverSpendingResult> {
  const view = requireView(ctx);
  const { from, to } = monthsOf(view, input);
  if (input.leftovers) {
    if (!view.months.some((m) => m.month === from))
      throw new Error(
        `The budget does not show ${from} (shown: ${view.months[0]?.month} to ${view.months[view.months.length - 1]?.month}).`,
      );
    const run = await coverFromLeftovers(ctx, from, accountDebt(view), input.dryRun);
    return { ...run, dryRun: Boolean(input.dryRun), from, to };
  }
  const months = view.months.map((m) => m.month).filter((m) => m >= from && m <= to);
  if (!view.months.some((m) => m.month === from) || !view.months.some((m) => m.month === to))
    throw new Error(
      `The budget does not show every month from ${from} to ${to} (shown: ${view.months[0]?.month} to ${view.months[view.months.length - 1]?.month}).`,
    );
  const { digits, format } = view.currency;
  const debt = accountDebt(view);
  const categories = allCategories(view).filter((c) => !c.income);
  const skippedDebt: CoverSpendingResult['skippedDebt'] = [];

  const { value, steps, ...report } = await writeGroup(
    ctx,
    {
      command: 'cover-spending',
      dryRun: input.dryRun,
      summary: (s) => `Covered overspending ${s.length} time${s.length === 1 ? '' : 's'}, ${from} to ${to}`,
    },
    async (group) => {
      const covered: CoverSpendingResult['covered'] = [];
      for (const month of months) {
        // Read once per month: covering one category changes no other's Available in the same month.
        const cells = requireView(group).months.find((m) => m.month === month)?.categories ?? {};
        for (const c of categories) {
          const [budgeted, , available] = cells[c.id] ?? [0, 0, 0];
          if (view.currency.sign(available) >= 0) continue;
          if (debt.has(c.id)) {
            skippedDebt.push({ month, category: c.name, available });
            continue;
          }
          const after = roundAmount(budgeted - available, digits);
          const done = await assign(group, { month, category: c.id, amount: after });
          if (!done.changed) throw new Error(`The budget did not take ${format(after)} for ${c.name} in ${month}.`);
          covered.push({
            month,
            categoryId: c.id,
            category: c.name,
            overspent: -available,
            budgetedBefore: budgeted,
            budgetedAfter: after,
          });
        }
      }
      return {
        covered,
        availableToBudget: requireView(group).months.find((m) => m.month === to)?.availableToBudget ?? 0,
      };
    },
  );
  const { covered, availableToBudget } = value;
  const total = roundAmount(
    covered.reduce((sum, c) => sum + c.overspent, 0),
    digits,
  );
  const lines = [
    !covered.length
      ? `Nothing is overspent from ${from} to ${to}. Nothing changed.`
      : `${input.dryRun ? 'Dry run: would cover' : 'Covered'} ${format(total)} of overspending from ${from} to ${to}:`,
    ...covered.map(
      (c) => `  ${c.month} ${c.category}: Budgeted ${format(c.budgetedBefore)} → ${format(c.budgetedAfter)}`,
    ),
    ...(skippedDebt.length
      ? [`Left alone, as debt the accounts came with: ${[...new Set(skippedDebt.map((s) => s.category))].join(', ')}`]
      : []),
    ...(covered.length ? [`${to} then has ${format(availableToBudget)} available to budget.`] : []),
    ...(input.dryRun && covered.length ? ['Nothing written.'] : []),
    ...(report.backupNote ? [report.backupNote] : []),
  ];
  return {
    summary: lines.join('\n'),
    dryRun: Boolean(input.dryRun),
    changed: steps.length > 0,
    from,
    to,
    covered,
    total,
    skippedDebt,
    availableToBudget,
    ...report,
  };
}
