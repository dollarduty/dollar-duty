// Payees' and Schedules' tables, as YNAB's web tables are: a column head sorts (ascending, descending, then the table's
// own order), and a narrow page scrolls the table sideways instead of squeezing its columns (Schedules' Payee, Account
// and Category were 15px, 11px and 0px in a 700px window).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextSort, sortRows } from '../../src/desktop/kit/sort';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('sorting a table by its column heads', () => {
  const rows = [{ n: 'b2', v: 5 }, { n: 'a', v: 9 }, { n: '', v: 1 }, { n: 'b10', v: 7 }];
  const by = { n: (r: (typeof rows)[0]) => r.n, v: (r: (typeof rows)[0]) => r.v };
  it('goes ascending, descending, then back to the table’s own order', () => {
    let s = nextSort(null, 'n');
    expect(s).toEqual({ key: 'n', dir: 'asc' });
    s = nextSort(s, 'n');
    expect(s).toEqual({ key: 'n', dir: 'desc' });
    expect(nextSort(s, 'n')).toBeNull();
    expect(nextSort(s, 'v')).toEqual({ key: 'v', dir: 'asc' });
  });
  it('sorts words with their digits as numbers, blanks last in both directions', () => {
    expect(sortRows(rows, { key: 'n', dir: 'asc' }, by).map((r) => r.n)).toEqual(['a', 'b2', 'b10', '']);
    expect(sortRows(rows, { key: 'n', dir: 'desc' }, by).map((r) => r.n)).toEqual(['b10', 'b2', 'a', '']);
  });
  it('sorts a name by its letters, past the emoji it opens with', () => {
    const cats = [{ n: '🏠 Rent' }, { n: '🍽️ Dining' }, { n: 'Bills' }];
    expect(sortRows(cats, { key: 'n', dir: 'asc' }, { n: (r) => r.n }).map((r) => r.n)).toEqual(['Bills', '🍽️ Dining', '🏠 Rent']);
  });
  it('sorts amounts as numbers and leaves the rows alone with no sort', () => {
    expect(sortRows(rows, { key: 'v', dir: 'desc' }, by).map((r) => r.v)).toEqual([9, 7, 5, 1]);
    expect(sortRows(rows, null, by)).toBe(rows);
  });
  it('is on every column of Payees and Schedules', () => {
    expect(read('src/desktop/payees/PayeesPage.tsx').match(/<SortHead /g)).toHaveLength(3);
    expect(read('src/desktop/schedules/SchedulesPage.tsx').match(/<SortHead /g)).toHaveLength(6);
  });
});

describe('a narrow page scrolls its table sideways', () => {
  it('gives Payees and Schedules a minimum width', () => {
    const css = read('src/desktop/app/chrome.css');
    expect(css).toMatch(/\.dd-page-table table\.dd-payees-table\s*{\s*min-width: \d+px/);
    expect(css).toMatch(/\.dd-page-table table\.dd-schedules-table\s*{\s*min-width: \d+px/);
    expect(read('src/desktop/payees/PayeesPage.tsx')).toContain('dd-payees-table');
    expect(read('src/desktop/schedules/SchedulesPage.tsx')).toContain('dd-schedules-table');
  });
});
