// The register as YNAB's web one is: a column head sorts it (newest first to begin with, amounts largest first, words
// A to Z, the same head again turns it round), and a shift-click ticks every row from the last one ticked.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../src/engine/budget';
import { isNewestFirst, NEWEST_FIRST, rangeBetween, registerOrder, SORTABLE, selectedTotal, sortedBy, validSort } from '../../src/desktop/model/register-sort';

const t = (id: string, date: string, amount: number, payee = '', category = '', memo: string | null = null) => ({ id, date, amount, payee, category, memo, accountName: 'Checking' }) as unknown as Transaction;
const rows = [t('a', '2026-12-09', -20, 'Landlord', '🏠 Rent'), t('b', '2026-12-08', 3200, 'Employer', 'Income'), t('c', '2026-12-08', -5, '', '🍽️ Dining', 'lunch'), t('d', '2026-12-01', -90, 'Comcast', '📱 Phone')];
const ids = (r: Transaction[]) => r.map((x) => x.id).join('');

describe('sorting the register by a column head', () => {
  it('starts newest first, and the same head turns it round', () => {
    expect(isNewestFirst(NEWEST_FIRST)).toBe(true);
    expect(sortedBy(NEWEST_FIRST, 'date')).toEqual({ key: 'date', dir: 'asc' });
    expect(ids(registerOrder(rows, NEWEST_FIRST))).toBe('abcd');
    expect(ids(registerOrder(rows, { key: 'date', dir: 'asc' }))).toBe('dcba');
  });
  it('sends amounts largest first, then smallest, and words A to Z first', () => {
    expect(sortedBy(NEWEST_FIRST, 'outflow')).toEqual({ key: 'outflow', dir: 'desc' });
    expect(sortedBy(NEWEST_FIRST, 'payee')).toEqual({ key: 'payee', dir: 'asc' });
    expect(ids(registerOrder(rows, { key: 'outflow', dir: 'desc' }))).toBe('dacb');
    expect(ids(registerOrder(rows, { key: 'outflow', dir: 'asc' }))).toBe('cadb');
    expect(ids(registerOrder(rows, { key: 'inflow', dir: 'desc' }))).toBe('bacd');
  });
  it('sorts words by their letters, blanks last either way', () => {
    expect(ids(registerOrder(rows, { key: 'category', dir: 'asc' }))).toBe('cbda');
    expect(ids(registerOrder(rows, { key: 'payee', dir: 'asc' }))).toBe('dbac');
    expect(ids(registerOrder(rows, { key: 'payee', dir: 'desc' }))).toBe('abdc');
    expect(ids(registerOrder(rows, { key: 'memo', dir: 'asc' }))).toBe('cabd');
  });
  it('sorts the Flag and Cleared heads as YNAB4 does: Red first to none, reconciled first to uncleared', () => {
    const f = (id: string, flag: string | null, cleared = false, reconciled = false) => ({ id, flag, cleared, reconciled }) as unknown as Transaction;
    const marked = [f('n', null), f('p', 'Purple'), f('r', 'Red'), f('g', 'Green'), f('u', null, false), f('c', null, true), f('x', null, true, true)];
    expect(sortedBy(NEWEST_FIRST, 'flag')).toEqual({ key: 'flag', dir: 'desc' });
    expect(ids(registerOrder(marked, { key: 'flag', dir: 'desc' }))).toBe('rgpnucx');
    expect(ids(registerOrder(marked, { key: 'flag', dir: 'asc' }))).toBe('nucxpgr');
    expect(ids(registerOrder(marked, { key: 'cleared', dir: 'desc' }))).toBe('xcnprgu');
  });
  it('has no sort on Running Balance, as in YNAB4 (its column is sortable = false)', () => {
    expect(SORTABLE).not.toContain('balance');
    expect(validSort({ key: 'balance', dir: 'asc' })).toBeNull();
    expect(validSort({ key: 'payee', dir: 'desc' })).toEqual({ key: 'payee', dir: 'desc' });
    expect(validSort('payee')).toBeNull();
  });
  it('keeps each register’s sort in this browser', () => {
    const src = readFileSync(new URL('../../src/desktop/accounts/saved-sort.ts', import.meta.url), 'utf8');
    expect(src).toContain("localStorage.setItem(KEY");
    expect(src).toContain('[register]: next');
  });
});

describe('the selection’s helpers, as YNAB4’s register has them', () => {
  it('adds the selected rows to the cent (Selected Total)', () => {
    expect(selectedTotal([{ amount: 0.1 }, { amount: 0.2 }, { amount: -0.3 }])).toBe(0);
    expect(selectedTotal([{ amount: -1200 }, { amount: 2400.5 }])).toBe(1200.5);
    expect(selectedTotal([])).toBe(0);
  });
  it('lets Shift, ⌘ and Ctrl-click on a row tick it', () => {
    const row = readFileSync(new URL('../../src/desktop/accounts/TransactionRow.tsx', import.meta.url), 'utf8');
    expect(row).toContain('onClickCapture');
    expect(row).toContain('e.shiftKey || e.metaKey || e.ctrlKey');
  });
});

describe('shift-click ticks a range', () => {
  const ids5 = ['a', 'b', 'c', 'd', 'e'];
  it('runs from the last one ticked to this, either way, both ends in', () => {
    expect(rangeBetween(ids5, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(ids5, 'd', 'b')).toEqual(['b', 'c', 'd']);
  });
  it('is just the row when none was ticked before, or it is no longer listed', () => {
    expect(rangeBetween(ids5, null, 'c')).toEqual(['c']);
    expect(rangeBetween(ids5, 'z', 'c')).toEqual(['c']);
    expect(rangeBetween(ids5, 'a', 'z')).toEqual([]);
  });
});

