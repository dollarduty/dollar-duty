// Changes to a month: money budgeted, moved and covered, Quick Budget and Auto-Assign, a category's overspending, notes.
import { roundAmount } from '../../core/currency';
import { addMonths, computeBudget, type Handling } from '../../core/math';
import { categoryBudgetId, HIDDEN_MASTER, monthBudgetId, UNCATEGORIZED } from '../../core/schema';
import { AUTO_ASSIGN_WORDS, type AutoAssign, fromNumbers, monthFill, type QuickBudget } from '../plan';
import { type Handlers, isDate, isMonth, noted, unchanged, type Work } from './changing';
import { FIELDS } from './fields';
import { sameAmount } from './records';
import type { Ctx, Fact } from '../model';
import { scheduledOutflows } from './schedules';

export interface BudgetingChanges {
  budget: { budget: number; month: string; categoryId: string };
  move: { move: number; month: string; from: string; to: string };
  /** '' removes the note. */
  note: { note: string; month: string; categoryId: string | null };
  /** Desktop's choice for a category's overspending from this month on: out of next month's Available to Budget, or kept in the category. */
  overspending: { overspending: Handling; month: string; categoryId: string };
  /**
   * Desktop's Quick Budget for a whole month: its empty cells filled, or every cell made 0. Averages go by `today` (yyyy-mm-dd).
   * With `categoryIds` (the categories picked on the budget page), only those of them the month's would fill.
   */
  quickBudget: { quickBudget: QuickBudget; month: string; today: string; categoryIds?: string[] };
  /**
   * Overspending covered among the categories picked: each category's budgeted in `month` moved by its amount, the
   * amounts adding up to nothing, as one act. Moves, so each is written relative to what the cell holds by then.
   */
  coverAmong: { coverAmong: Record<string, number>; month: string };
  /** New YNAB's Auto-Assign "Underfunded": each category of `add` budgeted that much more in `month`, what its target still needs. */
  underfunded: { underfunded: Record<string, number>; month: string };
  /** New YNAB's Auto-Assign: each category of `assign` given that assigned in `month` (auto-assign.ts works them out). */
  autoAssign: { autoAssign: AutoAssign; assign: Record<string, number>; month: string };
}

/** How Recent Moves names each Quick Budget. */
const QUICK_LABELS: Record<QuickBudget, string> = {
  'budgeted-last-month': 'budgeted last month',
  'outflows-last-month': 'outflows last month',
  average: 'average outflows',
  'average-year': 'average outflows for the year',
  scheduled: 'total scheduled outflows',
  'balance-to-zero': 'balances to 0',
  zero: '0 for every category',
};

/** The record that holds a category's month, or with no category the month's own. */
const cellOf = (month: string, categoryId: string | null) =>
  categoryId ? categoryBudgetId(month, categoryId) : monthBudgetId(month);

// biome-ignore lint/style/noNonNullAssertion: a budgeted amount always reads (0 when the cell is missing)
const budgetedIn = (c: Ctx, cell: string): number => FIELDS.budgeted.read(c, cell)! as number;

/** `rows` budgeted, unless one isn't a number or none differs from what is there. */
function budgeting(
  { c }: Work,
  month: string,
  rows: [categoryId: string, after: number][],
  moved: boolean,
): Fact[] | null {
  const facts: Fact[] = rows.map(([categoryId, after]) => {
    const key = cellOf(month, categoryId);
    return { key, field: 'budgeted', before: budgetedIn(c, key), after, ...(moved && { relative: true as const }) };
  });
  return !facts.length ||
    facts.some((f) => !Number.isFinite(f.after)) ||
    facts.every((f) => sameAmount(f.before as number, f.after as number, c))
    ? null
    : facts;
}

export const budgetingChanges: Handlers<BudgetingChanges> = {
  budget(work, { budget, month, categoryId }) {
    const facts = isMonth(month) && budgeting(work, month, [[categoryId, budget]], false);
    if (!facts) return unchanged();
    return noted(
      `${work.name(categoryId, 'a category')}: ${work.money(facts[0].before as number)} to ${work.money(budget)}`,
      facts,
      'budgeted-changed',
    );
  },

  move(work, { move, month, from, to }) {
    if (!isMonth(month) || from === to || !(move > 0)) return unchanged();
    const budgeted = (id: string) => budgetedIn(work.c, cellOf(month, id));
    const facts = budgeting(
      work,
      month,
      [
        [from, budgeted(from) - move],
        [to, budgeted(to) + move],
      ],
      true,
    );
    if (!facts) return unchanged();
    return noted(
      `Moved ${work.money(move)} from ${work.name(from, 'a category')} to ${work.name(to, 'a category')}`,
      facts,
      'money-moved',
    );
  },

  note({ c, name }, { note: typed, month, categoryId }) {
    if (!isMonth(month)) return unchanged();
    const note = typed.trim();
    const key = cellOf(month, categoryId);
    // biome-ignore lint/style/noNonNullAssertion: a note always reads ('' when the cell is missing)
    const fact: Fact = { key, field: 'note', before: FIELDS.note.read(c, key)!, after: note };
    return noted(
      `${note ? 'Note on' : 'Removed note on'} ${categoryId ? name(categoryId, 'a category') : month}`,
      [fact],
      note ? 'note-saved' : 'note-removed',
    );
  },

  overspending({ c, currency, name }, change) {
    if (!isMonth(change.month)) return unchanged();
    const { overspending, categoryId } = change;
    if (
      (overspending !== 'AffectsBuffer' && overspending !== 'Confined') ||
      c.live(categoryId)?.entityType !== 'category'
    )
      return unchanged();
    // Only a change of what the month does is written.
    const month = computeBudget(c.replica.entities.values(), currency.digits, change.month).months.find(
      (m) => m.month === change.month,
    );
    if ((month?.categories.get(categoryId)?.handling ?? 'AffectsBuffer') === overspending) return unchanged();
    const key = cellOf(change.month, categoryId);
    // biome-ignore lint/style/noNonNullAssertion: a handling always reads (null when the cell is missing)
    const fact: Fact = { key, field: 'overspending', before: FIELDS.overspending.read(c, key)!, after: overspending };
    return noted(
      `${name(categoryId, 'a category')}: overspending ${overspending === 'Confined' ? 'kept in the category' : 'taken from Available to Budget'}`,
      [fact],
      'overspending-changed',
    );
  },

  quickBudget({ c, currency }, change) {
    if (!isMonth(change.month)) return unchanged();
    if (!isDate(change.today)) return unchanged();
    // Every category of the outflow master categories, Uncategorized and Hidden aside.
    const masters = new Set(
      [...c.replica.entities.values()]
        .filter(
          (e) =>
            e.entityType === 'masterCategory' &&
            !e.isTombstone &&
            e.entityId !== HIDDEN_MASTER &&
            (e.type ?? 'OUTFLOW') === 'OUTFLOW',
        )
        .map((e) => e.entityId),
    );
    const picked = change.categoryIds && new Set(change.categoryIds);
    const categories = [...c.replica.entities.values()]
      .filter(
        (e) =>
          e.entityType === 'category' &&
          !e.isTombstone &&
          e.type !== 'INFLOW' &&
          masters.has(String(e.masterCategoryId)) &&
          (!picked || picked.has(e.entityId)),
      )
      .map((e) => e.entityId);
    const schedules = [...c.replica.entities.values()].filter(
      (e) => e.entityType === 'scheduledTransaction' && !e.isTombstone,
    );
    const through = [change.month, addMonths(change.today.slice(0, 7), 1)].sort()[1];
    const source = fromNumbers(
      computeBudget(c.replica.entities.values(), currency.digits, through),
      currency.digits,
      (m) => scheduledOutflows(schedules, m, currency.digits),
    );
    const facts: Fact[] = monthFill(source, change.quickBudget, change.month, categories, change.today).map(
      ([categoryId, after]) => {
        const key = cellOf(change.month, categoryId);
        return { key, field: 'budgeted', before: budgetedIn(c, key), after };
      },
    );
    if (!facts.length) return unchanged('nothing-to-fill');
    const among = picked ? ` (${picked.size === 1 ? '1 category' : `${picked.size} categories`})` : '';
    const what = picked && change.quickBudget === 'zero' ? 'budgets set to 0' : QUICK_LABELS[change.quickBudget];
    return noted(`Quick Budget for ${change.month}${among}: ${what}`, facts, 'budget-filled');
  },

  coverAmong({ c, currency, name }, change) {
    if (!isMonth(change.month)) return unchanged();
    const d = currency.digits;
    const legs = Object.entries(change.coverAmong)
      .map(([categoryId, amount]) => [categoryId, roundAmount(amount, d)] as const)
      .filter(([, amount]) => amount !== 0);
    // Only categories money is budgeted in (never Uncategorized's or Income's cell), and money only moved: what leaves
    // some arrives in the others, so Available to Budget is as it was.
    const units = legs.reduce((n, [, amount]) => n + Math.round(amount * 10 ** d), 0);
    const ok =
      legs.length > 1 &&
      units === 0 &&
      legs.every(
        ([id, amount]) =>
          Number.isFinite(amount) &&
          id !== UNCATEGORIZED &&
          c.live(id)?.entityType === 'category' &&
          c.live(id)?.type !== 'INFLOW',
      );
    if (!ok) return unchanged();
    const facts: Fact[] = legs.map(([categoryId, amount]) => {
      const key = cellOf(change.month, categoryId);
      const before = budgetedIn(c, key);
      return { key, field: 'budgeted', before, after: roundAmount(before + amount, d), relative: true as const };
    });
    const covered = legs.filter(([, amount]) => amount > 0).map(([id]) => id);
    return noted(
      `Covered overspending in ${covered.length === 1 ? name(covered[0], 'a category') : `${covered.length} categories`} for ${change.month}`,
      facts,
      'money-moved',
    );
  },

  underfunded({ c, currency }, change) {
    if (!isMonth(change.month)) return unchanged();
    const facts: Fact[] = Object.entries(change.underfunded).flatMap(([categoryId, add]) => {
      if (!Number.isFinite(add) || roundAmount(add, currency.digits) === 0) return [];
      const key = cellOf(change.month, categoryId);
      const before = budgetedIn(c, key);
      return [{ key, field: 'budgeted', before, after: roundAmount(before + add, currency.digits) }];
    });
    if (!facts.length) return unchanged('nothing-to-fill');
    return noted(`Quick Budget for ${change.month}: underfunded`, facts, 'budget-filled');
  },

  autoAssign({ c, currency }, change) {
    if (!isMonth(change.month)) return unchanged();
    const facts: Fact[] = Object.entries(change.assign).flatMap(([categoryId, amount]) => {
      // Never Uncategorized's or Income's cell, which Auto-Assign never offers.
      if (!Number.isFinite(amount) || categoryId === UNCATEGORIZED || c.live(categoryId)?.type === 'INFLOW') return [];
      const key = cellOf(change.month, categoryId);
      const before = budgetedIn(c, key);
      const after = roundAmount(amount, currency.digits);
      return sameAmount(before, after, c) ? [] : [{ key, field: 'budgeted', before, after }];
    });
    if (!facts.length) return unchanged('nothing-to-fill');
    return noted(
      `Auto-Assign for ${change.month}: ${AUTO_ASSIGN_WORDS[change.autoAssign] ?? change.autoAssign}`,
      facts,
      'budget-filled',
    );
  },
};
