// How the Budget screen writes a month ("yyyy-mm").

/** The month of `today` ("yyyy-mm-dd"), as the budget view gives it. */
export function currentMonth(today: string): string {
  return today.slice(0, 7);
}

export { formatMonth, formatShortMonth } from '../../sheets/entry/month-range';
