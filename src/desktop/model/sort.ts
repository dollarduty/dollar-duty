// Sorting a table by one column: once for ascending, and each click after that turns it the other way. Pure, so the
// model's register order can use it; the column head is kit/sort.tsx.

export type Sort = { key: string; dir: 'asc' | 'desc' } | null;

export const nextSort = (now: Sort, key: string, natural?: Sort): Sort => {
  if (!now) return natural?.key === key ? { key, dir: natural.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
  if (now.key !== key) return { key, dir: 'asc' };
  return { key, dir: now.dir === 'asc' ? 'desc' : 'asc' };
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** A name without the emoji or marks it opens with ("🏠 Rent/Mortgage" sorts as Rent/Mortgage), as YNAB sorts them. */
const plain = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '');

/** The rows by one column's value (words by the locale's order, digits as numbers); blank values stay last either way,
 *  unless `turnAll`: then descending is ascending upside down, blank and equal values too. */
export function sortRows<T>(
  rows: T[],
  sort: Sort,
  value: Record<string, (row: T) => string | number>,
  turnAll = false,
): T[] {
  const get = sort && value[sort.key];
  if (!sort || !get) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const rest = turnAll ? sign : 1;
  const blank = (v: string | number) => v === '';
  return rows
    .map((row, at) => ({ row, at, v: get(row) }))
    .sort((a, b) => {
      if (blank(a.v) !== blank(b.v)) return blank(a.v) ? rest : -rest;
      const by =
        typeof a.v === 'number' && typeof b.v === 'number'
          ? a.v - b.v
          : collator.compare(plain(String(a.v)), plain(String(b.v)));
      return by * sign || (a.at - b.at) * rest;
    })
    .map((x) => x.row);
}
