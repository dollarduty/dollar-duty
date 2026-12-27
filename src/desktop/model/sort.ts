// Sorting a table by one column, as YNAB's web tables do: once for ascending, again for descending, a third time to go
// back to the table's own order. Pure, so the model's register order can use it; the column head is kit/sort.tsx.

export type Sort = { key: string; dir: 'asc' | 'desc' } | null;

export const nextSort = (now: Sort, key: string, natural?: Sort): Sort => {
  if (!now) return natural?.key === key ? { key, dir: natural.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
  if (now.key !== key) return { key, dir: 'asc' };
  if (natural?.key === key) return now.dir === natural.dir ? null : natural;
  return now.dir === 'asc' ? { key, dir: 'desc' } : null;
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** A name without the emoji or marks it opens with ("🏠 Rent/Mortgage" sorts as Rent/Mortgage), as YNAB sorts them. */
const plain = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '');

/** The rows by one column's value (words by the locale's order, digits as numbers); blank values stay last either way. */
export function sortRows<T>(rows: T[], sort: Sort, value: Record<string, (row: T) => string | number>): T[] {
  const get = sort && value[sort.key];
  if (!sort || !get) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const blank = (v: string | number) => v === '';
  return rows
    .map((row, at) => ({ row, at, v: get(row) }))
    .sort((a, b) => {
      if (blank(a.v) !== blank(b.v)) return blank(a.v) ? 1 : -1;
      const by =
        typeof a.v === 'number' && typeof b.v === 'number'
          ? a.v - b.v
          : collator.compare(plain(String(a.v)), plain(String(b.v)));
      return by * sign || a.at - b.at;
    })
    .map((x) => x.row);
}
