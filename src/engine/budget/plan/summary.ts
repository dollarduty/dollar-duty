// The sums Available to Budget is made of, as the phone's assign sheet and the desktop's month summary both list them:
// in the engine so the two views use the same words, in the same order, signed the same way.
import type { Currency } from '../../core/currency';
import { type Month, RULES_WORDS } from '../model';

export interface SummaryLine {
  label: string;
  /** Signed as it adds into Available to Budget: overspending and budgeting take away. */
  amount: number;
  /** A line that takes away, listed with those even at zero (overspending, budgeting). */
  takes?: boolean;
}

/** "Nov", in the budget's date locale. */
function shortMonth(month: string, dates: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(dates.replace('_', '-'), { month: 'short', timeZone: 'UTC' }).format(
    Date.UTC(y, m - 1, 1),
  );
}

/** The month before `month`, yyyy-mm. */
function previous(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Not Budgeted (or Overbudgeted) last month, Overspent last month, Income and Budgeted this month: YNAB 4's own lines.
 * On new YNAB's rules, also what later months have budgeted, which YNAB's screen takes from this month.
 */
export function summaryLines(
  month: Pick<
    Month,
    'month' | 'notBudgetedLastMonth' | 'overspentLastMonth' | 'income' | 'budgeted' | 'assignedLater' | 'fromDebt'
  >,
  currency: Pick<Currency, 'sign' | 'dates'>,
): SummaryLine[] {
  const prev = shortMonth(previous(month.month), currency.dates);
  const now = shortMonth(month.month, currency.dates);
  // New YNAB's rules: its Ready to Assign Breakdown, line for line and figure for figure.
  if (month.assignedLater !== undefined)
    return [
      { label: `Left over from ${prev}`, amount: month.notBudgetedLastMonth },
      { label: `Income for ${now}`, amount: month.income },
      ...(month.fromDebt && currency.sign(month.fromDebt) !== 0
        ? [{ label: 'Inflow from debt accounts', amount: month.fromDebt }]
        : []),
      { label: `Cash overspending in ${prev}`, amount: -month.overspentLastMonth, takes: true },
      { label: `Assigned in ${now}`, amount: -month.budgeted, takes: true },
      { label: RULES_WORDS.assignedLater, amount: -month.assignedLater, takes: true },
    ];
  return [
    {
      label: `${currency.sign(month.notBudgetedLastMonth) < 0 ? 'Overbudgeted' : 'Not Budgeted'} in ${prev}`,
      amount: month.notBudgetedLastMonth,
    },
    { label: `Overspent in ${prev}`, amount: -month.overspentLastMonth, takes: true },
    { label: `Income for ${now}`, amount: month.income },
    { label: `Budgeted in ${now}`, amount: -month.budgeted, takes: true },
  ];
}

/**
 * A summary line's figure: "+₹540.00" added, "−₹8.60" taken away, the budget's own symbol on each (UI-35), and a zero,
 * or less than the currency's smallest unit, with no sign at all, so nothing reads "-0.00".
 */
export function summaryPart(n: number, currency: Pick<Currency, 'sign' | 'format'>): string {
  const sign = currency.sign(n);
  return sign === 0 ? currency.format(0) : `${sign < 0 ? '\u2212' : '+'}${currency.format(Math.abs(n))}`;
}
