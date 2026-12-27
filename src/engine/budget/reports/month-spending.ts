// What was spent: Reports' two reports and Activity's month total, worked out from the budget's months as the Budget
// screen shows them, so they never disagree with a number on that screen. Spending is a category's activity for the month taken as money out: a month where
// refunds outweighed spending counts as nothing spent, not as negative spending.
import type { Category, Month } from '../model';

export interface GroupSpending {
  group: string;
  spent: number;
  /** The group's categories that spent something, most first. */
  categories: { id: string; name: string; spent: number }[];
}

export interface MonthPair {
  month: string;
  budgeted: number;
  spent: number;
}

const spentOf = (activity: number) => Math.max(0, -activity);

/** Spending by master category for one month, most first, leaving out income and groups that spent nothing. */
export function spendingByGroup(categories: Category[], month: Month): GroupSpending[] {
  const groups = new Map<string, GroupSpending>();
  for (const c of categories) {
    if (c.income) continue;
    const spent = spentOf(month.categories[c.id]?.[1] ?? 0);
    if (spent === 0) continue;
    const group = groups.get(c.group) ?? { group: c.group, spent: 0, categories: [] };
    group.spent += spent;
    group.categories.push({ id: c.id, name: c.name, spent });
    groups.set(c.group, group);
  }
  for (const g of groups.values()) g.categories.sort((a, b) => b.spent - a.spent);
  return [...groups.values()].sort((a, b) => b.spent - a.spent);
}

/** One category's budgeted and spent amounts for the `count` months up to and including `last`, oldest first. */
export function budgetedVsSpent(months: Month[], categoryId: string, last: string, count: number): MonthPair[] {
  return months
    .filter((m) => m.month <= last)
    .slice(-count)
    .map((m) => {
      const row = m.categories[categoryId];
      return { month: m.month, budgeted: row?.[0] ?? 0, spent: spentOf(row?.[1] ?? 0) };
    });
}
