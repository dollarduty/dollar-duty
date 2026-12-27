// Quick Budget: the amounts offered for one category, and for every empty one in a month. The rules: docs/engine-spec/quick-budget.md.
import { roundAmount } from '../../core/currency';
import { addMonths, type BudgetNumbers, hasRealData } from '../../core/math';
import type { Month } from '../model';

export type QuickBudget =
  | 'budgeted-last-month'
  | 'outflows-last-month'
  | 'average'
  | 'average-year'
  | 'scheduled'
  | 'balance-to-zero'
  | 'zero';

/** `months`, on averages only: how many the average is over. */
export interface Suggestion {
  kind: QuickBudget;
  amount: number;
  months?: number;
}

/** In currency units; `spent` is positive when money went out. */
export interface QuickCell {
  budgeted: number;
  spent: number;
  balance: number;
}

/** Months are yyyy-mm. */
export interface QuickSource {
  hasData(month: string): boolean;
  cell(month: string, categoryId: string): QuickCell | undefined;
  scheduled(month: string, categoryId: string): number;
  /** The currency's decimal places. */
  digits: number;
}

const EMPTY: QuickCell = { budgeted: 0, spent: 0, balance: 0 };

/** How many months each average looks back at most, and the fewest it is offered for on one category. */
const AVERAGES = {
  average: { limit: 3, fewest: 2 },
  'average-year': { limit: 12, fewest: 4 },
};

const cellOf = (s: QuickSource, month: string, categoryId: string): QuickCell => s.cell(month, categoryId) ?? EMPTY;

/** The months an average is over: from the furthest one with data to the last one counted. */
function history(s: QuickSource, month: string, today: string, limit: number): string[] {
  const present = today.slice(0, 7);
  const last = month > present ? present : addMonths(present, -1);
  const months = Array.from({ length: limit }, (_, i) => addMonths(last, i + 1 - limit));
  const furthest = months.findIndex((m) => s.hasData(m));
  return furthest === -1 ? [] : months.slice(furthest);
}

export const historyMonths = (s: QuickSource, month: string, today: string): number =>
  history(s, month, today, AVERAGES['average-year'].limit).length;

/** What was spent over `months`, divided by how many there are. A half rounds up, towards positive. */
function averageSpent(s: QuickSource, months: string[], categoryId: string): number {
  if (months.length === 0) return 0;
  const total = months.reduce((sum, m) => sum + cellOf(s, m, categoryId).spent, 0);
  const scale = 10 ** s.digits;
  // The nudge is for halves that adding up decimals leaves just short of one.
  const units = Math.floor((total * scale) / months.length + 0.5 + 1e-7);
  return units === 0 ? 0 : units / scale;
}

/** What `kind` gives for a category. The history is looked up once, for however many categories are asked about. */
function amountsOf(s: QuickSource, kind: QuickBudget, month: string, today: string): (categoryId: string) => number {
  const lastMonth = addMonths(month, -1);
  switch (kind) {
    case 'budgeted-last-month':
      return (id) => roundAmount(cellOf(s, lastMonth, id).budgeted, s.digits);
    case 'outflows-last-month':
      return (id) => roundAmount(cellOf(s, lastMonth, id).spent, s.digits);
    case 'average':
    case 'average-year': {
      const months = history(s, month, today, AVERAGES[kind].limit);
      return (id) => averageSpent(s, months, id);
    }
    case 'scheduled':
      return (id) => roundAmount(s.scheduled(month, id), s.digits);
    case 'balance-to-zero':
      return (id) => {
        const { budgeted, balance } = cellOf(s, month, id);
        return roundAmount(budgeted - balance, s.digits);
      };
    case 'zero':
      return () => 0;
  }
}

/** What to offer for one category's budget in a month, in the order shown. */
export function cellSuggestions(s: QuickSource, month: string, categoryId: string, today: string): Suggestion[] {
  const plain = (kind: QuickBudget): Suggestion => ({ kind, amount: amountsOf(s, kind, month, today)(categoryId) });
  const average = (kind: keyof typeof AVERAGES): Suggestion[] => {
    const { limit, fewest } = AVERAGES[kind];
    const months = history(s, month, today, limit);
    return months.length < fewest ? [] : [{ kind, amount: averageSpent(s, months, categoryId), months: months.length }];
  };
  return [
    plain('budgeted-last-month'),
    plain('outflows-last-month'),
    ...average('average'),
    ...average('average-year'),
    plain('scheduled'),
    plain('balance-to-zero'),
  ];
}

/** The budget amounts to change in a month, by category. Only `zero` touches one that already has an amount. */
export function monthFill(
  s: QuickSource,
  kind: QuickBudget,
  month: string,
  categoryIds: string[],
  today: string,
): [string, number][] {
  const isEmpty = (id: string) => cellOf(s, month, id).budgeted === 0;
  if (kind === 'zero') return categoryIds.filter((id) => !isEmpty(id)).map((id) => [id, 0]);
  const amountOf = amountsOf(s, kind, month, today);
  return categoryIds
    .filter(isEmpty)
    .map((id): [string, number] => [id, amountOf(id)])
    .filter(([, amount]) => amount !== 0);
}

/** The view's months as quick budgeting reads them. */
export function fromMonths(months: Month[], digits: number): QuickSource {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  return {
    hasData: (month) => byMonth.get(month)?.hasData ?? false,
    cell(month, id) {
      const v = byMonth.get(month)?.categories[id];
      return v && { budgeted: v[0], spent: -v[1], balance: v[2] };
    },
    scheduled: (month, id) => byMonth.get(month)?.scheduled[id] ?? 0,
    digits,
  };
}

/**
 * The budget's numbers (in minor units, as src/engine/core/math.ts works them out) as quick budgeting reads them, with
 * the schedules' outflows of a month by category (src/engine/budget/changes/schedules.ts).
 */
export function fromNumbers(
  { months }: BudgetNumbers,
  digits: number,
  scheduled: (month: string) => ReadonlyMap<string, number>,
): QuickSource {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const unit = (n: number) => n / 10 ** digits || 0;
  return {
    hasData: (month) => {
      const m = byMonth.get(month);
      return Boolean(m && hasRealData(m));
    },
    cell(month, id) {
      const c = byMonth.get(month)?.categories.get(id);
      return c && { budgeted: unit(c.budgeted), spent: unit(c.spent), balance: unit(c.balance) };
    },
    scheduled: (month, id) => scheduled(month).get(id) ?? 0,
    digits,
  };
}
