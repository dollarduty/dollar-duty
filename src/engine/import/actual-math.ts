// The figures Actual Budget shows for each month of an envelope budget, worked out from its export, which doesn't hold
// them: what the import checks the YNAB 4 budget it makes against. The rules are Actual's own (read, not copied, from
// github.com/actualbudget/actual/packages/loot-core/src/server/budget/envelope.ts and base.ts):
// - A category's balance is last month's, plus what was budgeted, plus its transactions in on-budget accounts. A balance
//   below zero starts the next month at zero and comes off its To Budget, unless the category's month is set to keep it.
// - To Budget is last month's, plus what last month held, plus income, less overspending, budgeted and held money.
// - Money is held either by hand (an amount for the month) or, with none held by hand, as the month's income in the income
//   categories set to hold.
// - A transaction with no category counts nowhere.
// - Months start three before the first transaction's (or this month's, when that is earlier); anything budgeted earlier isn't counted.
// Tested against the figures Actual itself gives (test/import/actual-math.test.ts). Amounts are hundredths, as the export's.
import { addMonths } from '../core/months';
import type { ActualBudget } from './actual-types';
import { EARLIEST_MONTH } from './import-dates';

export interface ActualCategoryFigures {
  budgeted: number;
  /** Money in and out: negative when spent. */
  activity: number;
  balance: number;
  /** Whether a balance below zero stays on the category next month. */
  carryover: boolean;
}

export interface ActualMonthFigures {
  /** yyyy-mm */
  month: string;
  toBudget: number;
  /** Money held for later by hand, which wins over the income categories set to hold; 0 when none is. */
  heldByHand: number;
  /** The income categories whose income this month is held for the next: none when money is held by hand. */
  heldIncome: Set<string>;
  /** By expense category id: every one, each month. */
  categories: Map<string, ActualCategoryFigures>;
}

/**
 * Actual's first budget month: three before its first transaction's, or before `today`'s when that is earlier or there is
 * none. A deleted transaction counts, which can be of any year, so none is taken from before the first an import takes.
 */
export function actualFirstMonth(src: ActualBudget, today: string): string {
  const now = today.slice(0, 7);
  const first = src.firstMonth && src.firstMonth < now ? src.firstMonth : now;
  return addMonths(first < EARLIEST_MONTH ? EARLIEST_MONTH : first, -3);
}

/** Every month from Actual's first to `through`. */
export function actualMonths(src: ActualBudget, today: string, through: string): ActualMonthFigures[] {
  const onBudget = new Set(src.accounts.filter((a) => !a.offBudget).map((a) => a.id));
  const expenses = src.categories.filter((c) => !c.isIncome);
  const incomes = src.categories.filter((c) => c.isIncome);

  const activity = new Map<string, number>();
  const add = (month: string, categoryId: string | null, amount: number) => {
    if (categoryId) activity.set(`${month}/${categoryId}`, (activity.get(`${month}/${categoryId}`) ?? 0) + amount);
  };
  for (const t of src.transactions) {
    if (!onBudget.has(t.accountId)) continue;
    const month = t.date.slice(0, 7);
    if (t.isSplit) for (const s of t.splits) add(month, s.categoryId, s.amount);
    else add(month, t.categoryId, t.amount);
  }
  const budgeted = new Map(src.budgeted.map((b) => [`${b.month}/${b.categoryId}`, b]));
  const held = new Map(src.buffered.map((b) => [b.month, b.buffered]));

  const months: ActualMonthFigures[] = [];
  let before: { figures: ActualMonthFigures; held: number } | null = null;
  for (let month = actualFirstMonth(src, today); month <= through; month = addMonths(month, 1)) {
    const categories = new Map<string, ActualCategoryFigures>();
    let toBudget: number = before ? before.figures.toBudget + before.held : 0;
    for (const c of expenses) {
      const row = budgeted.get(`${month}/${c.id}`);
      const last = before?.figures.categories.get(c.id);
      const kept = last && (last.balance >= 0 || last.carryover) ? last.balance : 0;
      if (last) toBudget += last.balance - kept;
      const spent = activity.get(`${month}/${c.id}`) ?? 0;
      categories.set(c.id, {
        budgeted: row?.amount ?? 0,
        activity: spent,
        balance: kept + (row?.amount ?? 0) + spent,
        carryover: row?.carryover ?? false,
      });
      toBudget -= row?.amount ?? 0;
    }
    const heldByHand = held.get(month) ?? 0;
    const heldIncome = new Set<string>();
    let heldTotal = heldByHand;
    for (const c of incomes) {
      const income = activity.get(`${month}/${c.id}`) ?? 0;
      toBudget += income;
      if (heldByHand || !budgeted.get(`${month}/${c.id}`)?.carryover) continue;
      heldIncome.add(c.id);
      heldTotal += income;
    }
    toBudget -= heldTotal;
    const figures: ActualMonthFigures = { month, toBudget, heldByHand, heldIncome, categories };
    months.push(figures);
    before = { figures, held: heldTotal };
  }
  return months;
}
