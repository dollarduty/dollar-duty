// Age of Money's report page, shared by the desktop and the phone: the words both use (YNAB's Reflect copy), the
// 6-month / 1-year / 2-year windows, and the month-by-month series shaped from the engine's monthly ages. This is
// presentation only: the ages are the engine's (engine/budget/view/age-of-money.ts), never worked out here.
export const AGE_OF_MONEY_REPORT_WORDS = {
  current: 'Current',
  average: 'Average',
  understanding: 'Understanding Age of Money',
  description1: 'Age of Money is how long, on average, money sits in your account(s) between earning and spending it.',
  description2:
    'Want to have more time to make decisions? Tired of shifting money around at the last minute? Use Age of Money to help gauge the time between earning and spending.',
  // Our engine has no ten-transaction minimum (YNAB's copy), so the empty state says what this page actually needs.
  emptyTitle: 'No Age of Money yet.',
  emptyDescription:
    'It is worked out from what has been spent from the budget’s cash accounts. Once something is, it shows here.',
} as const;

export interface AgeOfMoneyWindow {
  id: '6m' | '1y' | '2y';
  label: string;
  /** How many of the latest months with a figure the window shows. */
  months: number;
}

/** YNAB's three Age of Money windows, in its order and its words. */
export const AGE_OF_MONEY_WINDOWS: readonly AgeOfMoneyWindow[] = [
  { id: '6m', label: '6 Months', months: 6 },
  { id: '1y', label: '1 Year', months: 12 },
  { id: '2y', label: '2 Years', months: 24 },
];

export interface AgeOfMoneyPoint {
  month: string;
  days: number;
}

export interface AgeOfMoneyReport {
  /** Oldest first: each month up to `current` that has a figure (no leading months without one). */
  points: AgeOfMoneyPoint[];
  /** The latest month's figure, as YNAB's Current shows it. */
  current: number | null;
  /** The windows worth offering: 6 Months / 1 Year from seven months of figures, and 2 Years from thirteen. */
  windows: AgeOfMoneyWindow[];
}

/** Age of Money's months as YNAB's report takes them: from the first month with a figure to this month, no future months. */
export function ageOfMoneyReport(
  months: readonly { month: string; days: number | null }[],
  current: string,
): AgeOfMoneyReport {
  const points = months
    .filter((m): m is AgeOfMoneyPoint => m.month <= current && m.days !== null)
    .map((m) => ({ month: m.month, days: m.days }))
    .sort((a, b) => a.month.localeCompare(b.month));
  // YNAB offers no window control until there is more than six months to choose from, and adds 2 Years past twelve.
  const windows =
    points.length > 12 ? [...AGE_OF_MONEY_WINDOWS] : points.length > 6 ? AGE_OF_MONEY_WINDOWS.slice(0, 2) : [];
  return { points, current: points.at(-1)?.days ?? null, windows };
}

/** The latest months inside a window, and their average age for the dashed reference overlay. */
export function ageOfMoneySlice(
  points: readonly AgeOfMoneyPoint[],
  monthsToShow: number,
): { points: AgeOfMoneyPoint[]; average: number | null } {
  const shown = points.slice(-Math.max(1, monthsToShow));
  const average = shown.length === 0 ? null : shown.reduce((sum, p) => sum + p.days, 0) / shown.length;
  return { points: shown, average };
}
