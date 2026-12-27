// An amount as a column draws it: the full figure, and the shorter one to fall back on when the column is narrow.

import type { Currency } from '../../../engine/budget/model';

export interface Amount {
  full: string;
  /** `full` without decimals when they are all zero, to fall back on in a narrow column; else null. */
  whole: string | null;
}

/** Formats an amount for the list; pass `whole` null when amounts are hidden. */
export function amountFormatter(
  full: (n: number) => string,
  whole: ((n: number) => string) | null,
  currency: Currency,
): (n: number) => Amount {
  return (n) => ({ full: full(n), whole: whole && currency.isWhole(n) ? whole(n) : null });
}
