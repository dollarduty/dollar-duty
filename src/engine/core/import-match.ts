// Which transaction already in the account an imported one is the same as. The rules: docs/engine-spec/import-matching.md.

export interface ImportedRow {
  date: string;
  amount: number;
  payee: string;
  checkNumber: string | null;
}

export interface MatchCandidate {
  id: string;
  date: string;
  amount: number;
  payee: string | null;
  checkNumber: string | null;
  origin: 'hand' | 'phone' | 'bank';
  hasImportId: boolean;
  hasBankId: boolean;
  isMatchedPair: boolean;
  /** These two are not for the transfer's other side. */
  isSplit: boolean;
  isSplitTransferSide: boolean;
  /** These two are only for the transfer's other side. `holdsTransfer`: one of its lines is a transfer. */
  isTransfer: boolean;
  holdsTransfer: boolean;
}

const DAYS_APART = 10;
const DAYS_APART_SAME_CHECK = 60;

const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.0005;

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * The whole number in a check number, or null when it isn't numeric. Kept as text: long bank
 * references would lose their last digits as numbers, and different ones would look the same.
 */
function wholeNumber(checkNumber: string | null): string | null {
  const [, sign, whole] = /^\s*([+-]?)(?=\.?\d)0*(\d*)(?:\.\d*)?\s*$/.exec(checkNumber ?? '') ?? [];
  if (whole === undefined) return null;
  if (whole === '') return '0';
  return sign === '-' ? `-${whole}` : whole;
}

function checkAgreesWith(row: ImportedRow): (c: MatchCandidate) => boolean {
  const check = wholeNumber(row.checkNumber);
  return (c) => check !== null && wholeNumber(c.checkNumber) === check;
}

/** The items with the lowest score, in the order given. */
function lowest<T>(items: T[], score: (item: T) => number): T[] {
  const scores = items.map(score);
  const least = scores.reduce((a, b) => Math.min(a, b), Infinity);
  return items.filter((_, i) => scores[i] === least);
}

/** The fewest letters added, removed or replaced to turn one text into the other. */
function lettersApart(a: string, b: string): number {
  const to = [...b];
  let row = [0, ...to.map((_, i) => i + 1)];
  [...a].forEach((letter, i) => {
    const next = [i + 1];
    to.forEach((other, j) => {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (letter === other ? 0 : 1)));
    });
    row = next;
  });
  return row[to.length];
}

/** The id of the one `row` matches, or null. `used`: ids taken by other rows. */
export function matchInAccount(
  row: ImportedRow,
  candidates: Iterable<MatchCandidate>,
  options: { ofx: boolean; used: ReadonlySet<string> },
): string | null {
  const sameCheck = checkAgreesWith(row);

  const possible: MatchCandidate[] = [];
  for (const c of candidates) {
    // The amount first: it is the cheapest check and rules out nearly all of a large account.
    if (
      sameAmount(c.amount, row.amount) &&
      !c.isMatchedPair &&
      !c.isSplit &&
      !c.isSplitTransferSide &&
      cameFromRightPlace(c, options.ofx) &&
      !options.used.has(c.id) &&
      isNearInDate(row, c, sameCheck)
    )
      possible.push(c);
  }

  const withCheck = possible.filter(sameCheck);
  const closest = withCheck.length > 0 ? withCheck : lowest(possible, (c) => daysApart(row.date, c.date));
  const named = lowest(closest, (c) => (c.payee === null ? Infinity : lettersApart(row.payee, c.payee)));
  return named.at(-1)?.id ?? null;
}

function cameFromRightPlace(c: MatchCandidate, ofx: boolean): boolean {
  if (c.origin === 'hand') return true;
  if (c.hasImportId) return false;
  return c.origin === 'phone' || c.hasBankId || ofx;
}

function isNearInDate(row: ImportedRow, c: MatchCandidate, sameCheck: (c: MatchCandidate) => boolean): boolean {
  const days = daysApart(row.date, c.date);
  return days <= DAYS_APART || (days <= DAYS_APART_SAME_CHECK && sameCheck(c));
}

/** The id of the import that is the other side of `row`, a transfer, among those of the account it goes to, or null. */
export function matchOtherSide(
  row: ImportedRow,
  candidates: Iterable<MatchCandidate>,
  used: ReadonlySet<string>,
): string | null {
  const sameCheck = checkAgreesWith(row);

  const possible: MatchCandidate[] = [];
  for (const c of candidates) {
    if (
      sameAmount(c.amount, -row.amount) &&
      c.origin !== 'hand' &&
      !c.isMatchedPair &&
      !c.isTransfer &&
      !c.holdsTransfer &&
      !used.has(c.id) &&
      isNearInDate(row, c, sameCheck)
    )
      possible.push(c);
  }
  return lowest(possible, (c) => daysApart(row.date, c.date))[0]?.id ?? null;
}
