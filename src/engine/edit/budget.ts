// What both views send for an act on the budget grid: a budgeted cell typed in, money moved between categories or to
// and from Available to Budget, overspending covered, a quick budget. The engine works out every number from the
// Change; the only arithmetic here is a typed sum and an amount taken off or added to a budgeted cell.
import { type AutoAssign, type AutoAssignOption, autoAssignCell, autoAssignInputs, cellSuggestions, fromMonths, type QuickBudget, type Suggestion, underfundedOf } from '../budget/plan';
import { type CategoryMonth, type Currency, type Month, roundAmount } from '../budget/model';
import type { Change } from '../budget/changes';
import { AMOUNT_LIMIT, type SumRounding } from '../core/currency';
import { typedSum, unitsOf } from './amount';
import type { TargetProgress } from '../core/targets';

type Money = Pick<Currency, 'parse' | 'digits' | 'sign'>;

/** An amount as a cell's editor starts with it: no grouping and no symbol, so it reads back exactly. */
export function editText(amount: number, currency: Pick<Currency, 'digits' | 'sign' | 'decimal'>): string {
  return currency.sign(amount) === 0 ? '' : amount.toFixed(currency.digits).replace('.', currency.decimal);
}

/**
 * A budgeted cell typed in ("120", "100+20", "-5", "" for 0): the change that sets it; null when nothing changes;
 * 'invalid' when the text isn't a sum. With `adding` (desktop's typed field, as new YNAB's): a leading "+" adds the
 * rest to what is there ("+10" on 40 is 50). A leading minus still sets a negative figure ("-5" is −5), as YNAB's does.
 * `rounding` 'nynab' (a budget on new YNAB's rules) brings a sub-cent sum to cents as new YNAB's field does (SumRounding).
 */
export function budgetChange(text: string, current: number, month: string, categoryId: string, currency: Money, adding = false, rounding?: SumRounding): Change | null | 'invalid' {
  const typed = text.trim();
  const adds = adding && typed.startsWith('+');
  const amount = typedSum(adds ? typed.slice(1) : typed, currency, rounding);
  if (amount === null || (adds && typed.length === 1)) return 'invalid';
  const budget = roundAmount(adds ? current + amount : amount, currency.digits);
  if (Math.abs(budget) >= AMOUNT_LIMIT) return 'invalid';
  return budget === roundAmount(current, currency.digits) ? null : { budget, month, categoryId };
}

/** A budgeted cell set to an amount the screen offers (a fill, a suggestion): the change, or null when nothing changes. */
export function budgetTo(amount: number, current: number, month: string, categoryId: string, currency: Pick<Currency, 'digits'>): Change | null {
  const budget = roundAmount(amount, currency.digits);
  return budget === roundAmount(current, currency.digits) ? null : { budget, month, categoryId };
}

/** Money moved from one category to others (or, covering, from others into one): an amount for each other category. */
export interface MoveLeg {
  categoryId: string;
  amount: number;
}

/**
 * The moves for money taken out of `category` (`cover` false) or brought into it to cover its overspending (`cover`
 * true). Each leg's amount must be more than nothing, to another category; moving out can't take more than the
 * category holds (`balance`). Null while that isn't so.
 *
 * With `budgeted` (what the category has budgeted now), a leg may be to or from Available to Budget (TO_BUDGET). That one
 * sets the category's budgeted figure, so it comes first: the others then add to or take from what it left.
 */
export function moveChanges(legs: readonly MoveLeg[], month: string, categoryId: string, balance: number, cover: boolean, currency: Pick<Currency, 'digits' | 'sign'>, budgeted?: number): Change[] | null {
  if (!legs.length) return null;
  const available = legs.filter((l) => l.categoryId === TO_BUDGET);
  if (available.length > (budgeted === undefined ? 0 : 1)) return null;
  if (!legs.every((l) => Number.isFinite(l.amount) && currency.sign(l.amount) > 0 && l.categoryId !== categoryId)) return null;
  const d = currency.digits;
  const total = legs.reduce((sum, l) => sum + unitsOf(l.amount, d), 0);
  if (!cover && total > Math.max(unitsOf(balance, d), 0)) return null;
  return [...available, ...legs.filter((l) => l.categoryId !== TO_BUDGET)].map((l) => {
    const amount = roundAmount(l.amount, d);
    if (l.categoryId === TO_BUDGET) return { budget: roundAmount((budgeted ?? 0) + (cover ? amount : -amount), d), month, categoryId };
    return cover ? { move: amount, month, from: l.categoryId, to: categoryId } : { move: amount, month, from: categoryId, to: l.categoryId };
  });
}

/** Money budgeted in `from` moved to `to`: one leg of moveChanges. */
export function moveChange(amount: number, month: string, from: string, fromBalance: number, to: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  return moveChanges([{ categoryId: to, amount }], month, from, fromBalance, false, currency)?.[0] ?? null;
}

/** "Transfer to Available to Budget": the amount taken off the category's budgeted. */
export function toAvailable(amount: number, cell: CategoryMonth, month: string, categoryId: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  return currency.sign(amount) > 0 ? { budget: roundAmount(cell[0] - amount, currency.digits), month, categoryId } : null;
}

/** "Move to a category" out of Available to Budget: the amount added to the category's budgeted. */
export function fromAvailable(amount: number, cell: CategoryMonth, month: string, categoryId: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  return currency.sign(amount) > 0 ? { budget: roundAmount(cell[0] + amount, currency.digits), month, categoryId } : null;
}

/** "Cover overbudgeting": what was budgeted beyond Available to Budget taken off a category's budgeted. */
export function coverOverbudget(availableToBudget: number, cell: CategoryMonth, month: string, categoryId: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  return currency.sign(availableToBudget) < 0 ? toAvailable(roundAmount(-availableToBudget, currency.digits), cell, month, categoryId, currency) : null;
}

/** "Cover overspending": the overspent amount moved from `from` into the overspent category, whatever `from` holds. */
export function coverChange(overspent: CategoryMonth, month: string, from: string, to: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  const available = overspent[2];
  if (currency.sign(available) >= 0) return null;
  return moveChanges([{ categoryId: from, amount: roundAmount(-available, currency.digits) }], month, to, 0, true, currency)?.[0] ?? null;
}

/** The pickers' choice for the month's Available to Budget (Ready to Assign), beside the categories. */
export const TO_BUDGET = '__available__';

/**
 * "Cover overspending" with `amount` (the overspending, or less) from `from`, which holds `holds`: from Available to Budget
 * (TO_BUDGET), the amount added to the overspent category's budgeted; from a category, moved out of it. Null when the
 * amount is nothing or the source holds less than it, so covering never just moves the overspending somewhere else.
 */
export function coverFrom(amount: number, overspent: CategoryMonth, month: string, from: string, holds: number, to: string, currency: Pick<Currency, 'digits' | 'sign'>): Change | null {
  if (!Number.isFinite(amount) || currency.sign(amount) <= 0 || from === to) return null;
  if (unitsOf(amount, currency.digits) > unitsOf(holds, currency.digits)) return null;
  if (from === TO_BUDGET) return fromAvailable(amount, overspent, month, to, currency);
  return moveChanges([{ categoryId: from, amount }], month, to, 0, true, currency)?.[0] ?? null;
}

/** Where Cover starts: Available to Budget when it holds the overspending, as YNAB starts; otherwise nothing chosen. */
export function coverDefault(toBudget: number, amount: number, currency: Pick<Currency, 'digits'>): string {
  return unitsOf(amount, currency.digits) > 0 && unitsOf(toBudget, currency.digits) >= unitsOf(amount, currency.digits) ? TO_BUDGET : '';
}

/** Desktop's overspending choice for a category from this month on: kept in the category ('carry') or out of next month's Available to Budget. */
export function overspendingChange(carry: boolean, month: string, categoryId: string): Change {
  return { overspending: carry ? 'Confined' : 'AffectsBuffer', month, categoryId };
}

/** Desktop's Quick Budget for a whole month, or with `categoryIds` for the categories picked alone. */
export function quickBudgetChange(kind: QuickBudget, month: string, today: string, categoryIds?: readonly string[]): Change {
  return { quickBudget: kind, month, today, ...(categoryIds && { categoryIds: [...categoryIds] }) };
}

/**
 * "Cover overspending" among the categories picked: each overspent one, in the order picked, gets what it is short from
 * those with money available, taken in the order picked, as far as their money goes. `covered` is what moves, `short`
 * what stays overspent. Null change when nothing can move (none overspent, or none with money).
 */
export function coverAmong(month: Pick<Month, 'month' | 'categories'>, picked: readonly string[], digits: number): { change: Change | null; covered: number; short: number } {
  const unit = 10 ** digits;
  const left = new Map(picked.map((id) => [id, Math.round((month.categories[id]?.[2] ?? 0) * unit)]));
  const donors = picked.filter((id) => (left.get(id) ?? 0) > 0);
  const moved = new Map<string, number>();
  let covered = 0;
  let short = 0;
  for (const id of picked) {
    let need = -(left.get(id) ?? 0);
    if (need <= 0) continue;
    for (const from of donors) {
      const has = left.get(from) ?? 0;
      const take = Math.min(has, need);
      if (take <= 0) continue;
      left.set(from, has - take);
      moved.set(from, (moved.get(from) ?? 0) - take);
      moved.set(id, (moved.get(id) ?? 0) + take);
      need -= take;
      covered += take;
      if (!need) break;
    }
    short += need;
  }
  const legs = Object.fromEntries([...moved].filter(([, n]) => n !== 0).map(([id, n]) => [id, n / unit]));
  return { change: covered ? { coverAmong: legs, month: month.month } : null, covered: covered / unit, short: short / unit };
}

/** One amount a category's budgeted cell can be filled in with: desktop's quick budget for the one category, or zero; on new YNAB's rules, its Auto-Assign. */
export interface CellFill {
  /** 'underfunded': what meets the category's target this month (new YNAB's Auto-Assign). */
  kind: QuickBudget | AutoAssign;
  label: string;
  amount: number;
}

/**
 * What a category's budgeted cell can be set to (desktop's handleAutoSuggest, in its order, then zero), worded as the
 * month's Quick Budget words them, the same in both views. Amounts the cell already holds are left out, as picking them
 * would change nothing; the change a fill makes is budgetTo's (desktop) or the number pad's (phone).
 */
export function cellFills(months: Month[], month: string, categoryId: string, today: string, currency: Pick<Currency, 'digits' | 'sign' | 'plain'>, target?: TargetProgress): CellFill[] {
  const cell = months.find((m) => m.month === month)?.categories[categoryId];
  const now = cell?.[0] ?? 0;
  // What meets the target or covers the overspending, first, as new YNAB's inspector lists Underfunded first.
  const short = underfundedOf(categoryId, cell, target);
  const underfunded: CellFill[] = currency.sign(short) > 0 ? [{ kind: 'underfunded', label: 'Underfunded', amount: roundAmount(now + short, currency.digits) }] : [];
  const label = (s: Suggestion) =>
    s.kind === 'budgeted-last-month' ? 'Budgeted last month'
    : s.kind === 'outflows-last-month' ? 'Outflows last month'
    : s.kind === 'average' || s.kind === 'average-year' ? `Average outflows, last ${s.months} months`
    : s.kind === 'scheduled' ? 'Scheduled outflows this month'
    : `Balance to ${currency.plain(0)}`;
  const fills = [...cellSuggestions(fromMonths(months, currency.digits), month, categoryId, today).map((s) => ({ kind: s.kind, label: label(s), amount: s.amount })), { kind: 'zero' as const, label: 'Set budget to zero', amount: 0 }];
  // A suggestion of nothing is the same as zero, listed once at the end.
  return [...underfunded, ...fills.filter((f) => currency.sign(f.amount - now) !== 0 && (f.kind === 'zero' || currency.sign(f.amount) !== 0))];
}

/**
 * New YNAB's Auto-Assign "Underfunded" for `month`: each category's underfundedOf budgeted, in one change; null when none
 * is short. `owed` is what the cards owe by payment category (cardsOwe), on new YNAB's rules only.
 */
export function underfundedChange(month: Month, owed: Record<string, number> = {}): Change | null {
  const ids = new Set([...Object.keys(month.targets ?? {}), ...Object.keys(month.categories)]);
  const add = Object.fromEntries([...ids].flatMap((id) => {
    const n = underfundedOf(id, month.categories[id], month.targets?.[id], id in owed ? owed[id] : undefined, month.covering?.[id] ?? 0, month.bills?.[id]?.short);
    return n > 0 ? [[id, n]] : [];
  }));
  return Object.keys(add).length ? { underfunded: add, month: month.month } : null;
}

/** An Auto-Assign option picked for a whole month: the change that gives each category its amount. */
export function autoAssignChange(option: AutoAssignOption, month: string): Change | null {
  return Object.keys(option.assign).length ? { autoAssign: option.kind, assign: option.assign, month } : null;
}

/**
 * What a category's budgeted can be set to, as the phone's number pad and the category's Target card offer it: on new
 * YNAB's rules its Auto-Assign (autoAssignFills), else desktop's quick budget for the cell (cellFills).
 */
export function categoryFills(
  view: Omit<Parameters<typeof autoAssignInputs>[0], 'rules' | 'currency' | 'months'> & { months: Month[]; today: string; rules?: string; currency: Pick<Currency, 'digits' | 'sign' | 'plain'> },
  month: string,
  categoryId: string,
): CellFill[] {
  if (view.rules === 'nynab') return autoAssignFills({ ...view, rules: 'nynab' }, month, categoryId);
  const target = view.months.find((m) => m.month === month)?.targets?.[categoryId];
  return cellFills(view.months, month, categoryId, view.today, view.currency, target);
}

/**
 * On new YNAB's rules, what a category's assigned can be set to: new YNAB's Auto-Assign for the one category, worded as
 * its inspector words them, the same in both views, then nothing assigned. Amounts the cell already holds are left out.
 */
export function autoAssignFills(view: Parameters<typeof autoAssignInputs>[0], month: string, categoryId: string): CellFill[] {
  return autoAssignCell(autoAssignInputs(view, month), categoryId);
}
