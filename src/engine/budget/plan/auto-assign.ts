// New YNAB's Auto-Assign: what its inspector offers for a month, or one category, on a budget kept on new YNAB's rules.
// Worked out against YNAB's own panel for the same plan (test/budget/auto-assign.test.ts):
// - Underfunded: what a target still needs this month, or what brings an overspent Available back to zero; for a card's
//   payment category, what the card owes less what the category holds.
// - Assigned Last Month / Spent Last Month: the month before's assigned, or its spending (refunds taking off), as this
//   month's assigned. Card payment categories count in what was assigned; in what was spent, YNAB's month totals leave
//   them out, and one on its own offers what was paid to the card instead: Paid Last Month, Average Paid.
// - Average Assigned / Average Spent: the same over the months since the category first had any (at most the last 12),
//   each category's rounded to the cent, a half up.
// - Reduce Overfunding: what a target holds or was given beyond what it asks for (TargetProgress.over); for a card's
//   payment category, what it holds beyond what the card owes, never more than the month assigned.
// - Reset Available Amount: Available brought to zero. Reset Assigned Amount: nothing assigned.
// Uncategorized is never given any. Each option's amounts are each category's assigned once it is picked.
import { roundAmount } from '../../core/currency';
import { addMonths } from '../../core/math';
import { isCardType, preYnabDebtCategoryId, UNCATEGORIZED } from '../../core/schema';
import type { TargetProgress } from '../../core/targets';
import type { Account, CategoryMonth, Month } from '../model';

export type AutoAssign =
  | 'underfunded'
  | 'assigned-last-month'
  | 'spent-last-month'
  | 'average-assigned'
  | 'average-spent'
  | 'reduce-overfunding'
  | 'reset-available'
  | 'reset-assigned';

/** The options in YNAB's order, worded as YNAB words them, the same in both views. */
export const AUTO_ASSIGN: readonly AutoAssign[] = [
  'underfunded',
  'assigned-last-month',
  'spent-last-month',
  'average-assigned',
  'average-spent',
  'reduce-overfunding',
  'reset-available',
  'reset-assigned',
];
export const AUTO_ASSIGN_WORDS: Record<AutoAssign, string> = {
  underfunded: 'Underfunded',
  'assigned-last-month': 'Assigned Last Month',
  'spent-last-month': 'Spent Last Month',
  'average-assigned': 'Average Assigned',
  'average-spent': 'Average Spent',
  'reduce-overfunding': 'Reduce Overfunding',
  'reset-available': 'Reset Available Amount',
  'reset-assigned': 'Reset Assigned Amount',
};

/** The same two for a card's payment category on its own: what was paid to the card. */
const PAID_WORDS: Partial<Record<AutoAssign, string>> = {
  'spent-last-month': 'Paid Last Month',
  'average-spent': 'Average Paid',
};

/** What the cards owe, by their payment category's id: what an open card's balance is below zero, 0 when it isn't. */
export function cardsOwe(
  accounts: readonly Pick<Account, 'id' | 'balance' | 'onBudget' | 'type'>[],
): Record<string, number> {
  const owed: Record<string, number> = {};
  for (const a of accounts)
    if (a.onBudget && isCardType(a.type)) owed[preYnabDebtCategoryId(a.id)] = Math.max(0, -a.balance);
  return owed;
}

/**
 * What Underfunded gives one category: what its target still needs this month, or what brings an overspent Available
 * back to zero, whichever is more; for a card's payment category (`owed` given), what the card owes beyond what the
 * category holds. For the whole month (`covering` given) YNAB counts a card's less what covering the month's card
 * overspending brings it, as Underfunded covers that too, and, for a card with a target of its own, only the target and
 * the overspending (its panel: DD E1 card $100 alone, $30 in the month's $1,264.51; Test Card $630 alone, $570 in it).
 * A card being paid off by a date asks for its month's share alone, on its own too (DD Eval's Everyday Card: $54.17 of $650).
 * `bills`: what the month's schedules will take beyond what is there (Month.bills); a target's share counts towards it,
 * so the larger of the two is asked (DD Eval's Travel Rewards Card in January: $650.00, not both).
 * 0 when nothing, and always for Uncategorized.
 */
export function underfundedOf(
  categoryId: string,
  cell: CategoryMonth | undefined,
  target: TargetProgress | undefined,
  owed?: number,
  covering?: number,
  bills = 0,
): number {
  if (categoryId === UNCATEGORIZED) return 0;
  const short = target?.state === 'underfunded' ? target.underfunded : 0;
  const available = cell?.[2] ?? 0;
  const gap =
    owed === undefined || target?.payoff || (covering !== undefined && target) ? 0 : owed - (covering ?? 0) - available;
  return Math.max(short, -available, gap, bills, 0);
}

/**
 * What Reduce Overfunding takes off one category: beyond what its target asks, or for a card beyond what it owes. A card
 * being paid off by a date goes by its target. (DD Eval, December: $638.17 in all, its Everyday Card $88.46 of it.)
 */
export function overfundedOf(
  categoryId: string,
  cell: CategoryMonth | undefined,
  target: TargetProgress | undefined,
  owed?: number,
): number {
  if (categoryId === UNCATEGORIZED || !cell) return 0;
  if (owed !== undefined && !target?.payoff) return Math.max(0, Math.min(cell[2] - owed, cell[0]));
  return target?.state === 'overfunded' ? target.over : 0;
}

/** One option for a month: each category's assigned once picked (only those it changes), and the figure YNAB shows. */
export interface AutoAssignOption {
  kind: AutoAssign;
  label: string;
  /** Underfunded and Reduce Overfunding: what they add or take off in all. The others: the month's assigned once picked. */
  figure: number;
  /** By category id, the assigned it gets; categories it leaves as they are are left out. */
  assign: Record<string, number>;
}

interface Inputs {
  months: readonly Month[];
  month: string;
  /** The categories it may change: the budget's shown categories, Income, Uncategorized and hidden ones aside. */
  categoryIds: readonly string[];
  /** cardsOwe's. */
  owed: Record<string, number>;
  digits: number;
}

/** Each category's assigned under one option, in currency units, before leaving out what it doesn't change. */
function amounts(
  kind: AutoAssign,
  { months, month, categoryIds, owed, digits }: Inputs,
  whole: boolean,
): Map<string, number> {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const now = byMonth.get(month);
  const cellOf = (m: string, id: string) => byMonth.get(m)?.categories[id];
  /** What a category spent in a month; for a card's payment category, what was paid to the card. */
  const spentIn = (m: string, id: string, card: boolean) =>
    card ? (byMonth.get(m)?.paid?.[id] ?? 0) : -(cellOf(m, id)?.[1] ?? 0);
  const scale = 10 ** digits;
  const units = (n: number) => Math.round(n * scale);
  const last = addMonths(month, -1);
  const out = new Map<string, number>();
  for (const id of categoryIds) {
    if (id === UNCATEGORIZED) continue;
    const cell = now?.categories[id];
    const assigned = cell?.[0] ?? 0;
    const card = id in owed;
    const target = now?.targets?.[id];
    switch (kind) {
      case 'underfunded':
        out.set(
          id,
          assigned +
            underfundedOf(
              id,
              cell,
              target,
              card ? owed[id] : undefined,
              whole ? (now?.covering?.[id] ?? 0) : undefined,
              now?.bills?.[id]?.short,
            ),
        );
        break;
      case 'reduce-overfunding':
        out.set(id, assigned - overfundedOf(id, cell, target, card ? owed[id] : undefined));
        break;
      case 'reset-available':
        out.set(id, assigned - (cell?.[2] ?? 0));
        break;
      case 'reset-assigned':
        out.set(id, 0);
        break;
      case 'assigned-last-month':
        out.set(id, cellOf(last, id)?.[0] ?? 0);
        break;
      case 'spent-last-month':
        if (!card || !whole) out.set(id, spentIn(last, id, card));
        break;
      case 'average-assigned':
      case 'average-spent': {
        if (card && whole && kind === 'average-spent') break;
        // From the first of the last 12 months the category had anything assigned or spent, through last month.
        const values: number[] = [];
        for (let k = 12; k >= 1; k--) {
          const m = addMonths(month, -k);
          const a = units(cellOf(m, id)?.[0] ?? 0);
          const s = units(spentIn(m, id, card));
          if (!values.length && a === 0 && s === 0) continue;
          values.push(kind === 'average-assigned' ? a : s);
        }
        out.set(id, values.length ? Math.round(values.reduce((t, v) => t + v, 0) / values.length) / scale : 0);
        break;
      }
    }
  }
  return out;
}

/** One option for `month`: for the whole month, or (`whole` false) for its categories each on its own, as a cell's menu offers it. */
export function autoAssignOption(kind: AutoAssign, inputs: Inputs, whole = true): AutoAssignOption {
  const { months, month, digits } = inputs;
  const now = months.find((m) => m.month === month);
  const all = amounts(kind, inputs, whole);
  const assign: Record<string, number> = {};
  let total = 0;
  let delta = 0;
  for (const [id, n] of all) {
    const after = roundAmount(n, digits);
    const before = roundAmount(now?.categories[id]?.[0] ?? 0, digits);
    total += after;
    delta += after - before;
    if (after !== before) assign[id] = after;
  }
  const figure =
    kind === 'underfunded'
      ? delta
      : kind === 'reduce-overfunding'
        ? -delta
        : kind === 'reset-available' || kind === 'reset-assigned'
          ? 0
          : total;
  const [only] = whole || inputs.categoryIds.length !== 1 ? [] : inputs.categoryIds;
  const label = (only !== undefined && only in inputs.owed && PAID_WORDS[kind]) || AUTO_ASSIGN_WORDS[kind];
  return { kind, label, figure: roundAmount(figure, digits), assign };
}

/**
 * Every option for `month`, in YNAB's order: Underfunded and Reduce Overfunding only while they would change anything.
 * `whole` false: for one category on its own (`categoryIds` holding just it), as YNAB's inspector lists them for it.
 */
export function autoAssignOptions(inputs: Inputs, whole = true): AutoAssignOption[] {
  return AUTO_ASSIGN.map((k) => autoAssignOption(k, inputs, whole)).filter(
    (o) => (o.kind !== 'underfunded' && o.kind !== 'reduce-overfunding') || Object.keys(o.assign).length > 0,
  );
}

/** What one category's assigned becomes under each option, for its cell's menu: those that would change it, in YNAB's order. */
export function autoAssignCell(
  inputs: Omit<Inputs, 'categoryIds'>,
  categoryId: string,
): { kind: AutoAssign; label: string; amount: number }[] {
  return AUTO_ASSIGN.flatMap((kind) => {
    const o = autoAssignOption(kind, { ...inputs, categoryIds: [categoryId] }, false);
    return categoryId in o.assign ? [{ kind, label: o.label, amount: o.assign[categoryId] }] : [];
  });
}

/** What the options read from a view of the budget for `month`: its shown categories, and on new YNAB's rules what the cards owe. */
export function autoAssignInputs(
  view: {
    months: readonly Month[];
    categories: readonly { id: string; income: boolean }[];
    accounts: readonly Pick<Account, 'id' | 'balance' | 'onBudget' | 'type'>[];
    rules: string;
    currency: { digits: number };
  },
  month: string,
): Inputs {
  return {
    months: view.months,
    month,
    categoryIds: view.categories.filter((c) => !c.income && c.id !== UNCATEGORIZED).map((c) => c.id),
    owed: view.rules === 'nynab' ? cardsOwe(view.accounts) : {},
    digits: view.currency.digits,
  };
}

/** What both views ask before an option is applied to a whole month; `categories` is how many it changes. */
export function autoAssignQuestion(
  o: Pick<AutoAssignOption, 'kind' | 'figure' | 'assign'>,
  month: string,
  lastMonth: string,
  money: (n: number) => string,
): string {
  const n = Object.keys(o.assign).length;
  const changes = `This changes ${n === 1 ? '1 category' : `${n} categories`}.`;
  switch (o.kind) {
    case 'underfunded':
      return `Assign what ${n === 1 ? 'a category still needs' : `${n} categories still need`} in ${month}? This adds ${money(o.figure)}.`;
    case 'assigned-last-month':
      return `Assign each category in ${month} what it was assigned in ${lastMonth}? ${changes}`;
    case 'spent-last-month':
      return `Assign each category in ${month} what it spent in ${lastMonth}? ${changes}`;
    case 'average-assigned':
      return `Assign each category in ${month} its average assigned? ${changes}`;
    case 'average-spent':
      return `Assign each category in ${month} its average spending? ${changes}`;
    case 'reduce-overfunding':
      return `Take back what ${n === 1 ? 'a category holds' : `${n} categories hold`} beyond ${n === 1 ? 'its target' : 'their targets'} in ${month}? This returns ${money(o.figure)} to Ready to Assign.`;
    case 'reset-available':
      return `Bring every category’s Available in ${month} to ${money(0)}? ${changes}`;
    case 'reset-assigned':
      return `Assign ${money(0)} to every category in ${month}? ${changes}`;
  }
}

/** The month's options are worded as YNAB's month panel words them: its two resets in the plural. */
export const autoAssignMonthLabel = (kind: AutoAssign) =>
  kind === 'reset-available'
    ? 'Reset Available Amounts'
    : kind === 'reset-assigned'
      ? 'Reset Assigned Amounts'
      : AUTO_ASSIGN_WORDS[kind];
