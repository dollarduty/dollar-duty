// Payees' and Schedules' tables, as YNAB's web tables are: a column head sorts (ascending, then the other way
// with each click), and a narrow page scrolls the table sideways instead of squeezing its columns (Schedules' Payee, Account
// and Category were 15px, 11px and 0px in a 700px window).
import { describe, expect, it } from 'vitest';
import { nextSort, sortRows } from '../../src/desktop/kit/sort';

describe('sorting a table by its column heads', () => {
  const rows = [
    { n: 'b2', v: 5 },
    { n: 'a', v: 9 },
    { n: '', v: 1 },
    { n: 'b10', v: 7 },
  ];
  const by = { n: (r: (typeof rows)[0]) => r.n, v: (r: (typeof rows)[0]) => r.v };
  it('goes ascending, descending, then ascending again', () => {
    let s = nextSort(null, 'n');
    expect(s).toEqual({ key: 'n', dir: 'asc' });
    s = nextSort(s, 'n');
    expect(s).toEqual({ key: 'n', dir: 'desc' });
    expect(nextSort(s, 'n')).toEqual({ key: 'n', dir: 'asc' });
    expect(nextSort(s, 'v')).toEqual({ key: 'v', dir: 'asc' });
  });
  it('sorts words with their digits as numbers, blanks last in both directions', () => {
    expect(sortRows(rows, { key: 'n', dir: 'asc' }, by).map((r) => r.n)).toEqual(['a', 'b2', 'b10', '']);
    expect(sortRows(rows, { key: 'n', dir: 'desc' }, by).map((r) => r.n)).toEqual(['b10', 'b2', 'a', '']);
  });
  it('turns every row over when asked to, blank and equal values too', () => {
    const same = [
      { n: 'x', id: 1 },
      { n: '', id: 2 },
      { n: 'x', id: 3 },
    ];
    const ids = (dir: 'asc' | 'desc') => sortRows(same, { key: 'n', dir }, { n: (r) => r.n }, true).map((r) => r.id);
    expect(ids('asc')).toEqual([1, 3, 2]);
    expect(ids('desc')).toEqual([2, 3, 1]);
  });
  it('sorts a name by its letters, past the emoji it opens with', () => {
    const cats = [{ n: '🏠 Rent' }, { n: '🍽️ Dining' }, { n: 'Bills' }];
    expect(sortRows(cats, { key: 'n', dir: 'asc' }, { n: (r) => r.n }).map((r) => r.n)).toEqual([
      'Bills',
      '🍽️ Dining',
      '🏠 Rent',
    ]);
  });
  it('sorts amounts as numbers and leaves the rows alone with no sort', () => {
    expect(sortRows(rows, { key: 'v', dir: 'desc' }, by).map((r) => r.v)).toEqual([9, 7, 5, 1]);
    expect(sortRows(rows, null, by)).toBe(rows);
  });
});
