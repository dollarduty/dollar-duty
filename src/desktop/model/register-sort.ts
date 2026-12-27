// A register's column heads sort it as YNAB's web register does: newest first to begin with, a click on another head
// sorts by it (dates and amounts largest first, words A to Z), a click on the same head turns it round. A sorted
// register orders every transaction, not only the ones read so far, then shows the first of them. The columns that sort are
// YNAB 4's (RegisterMainGrid: every column but Running Balance, which is sortable = false), and each account keeps its sort.
import { FLAGS, type Transaction } from '../../engine/budget/model';
import { type Sort, sortRows } from './sort';

export type RegisterColumn =
  | 'account'
  | 'flag'
  | 'date'
  | 'check'
  | 'payee'
  | 'category'
  | 'memo'
  | 'outflow'
  | 'inflow'
  | 'cleared';
export const SORTABLE: RegisterColumn[] = [
  'account',
  'flag',
  'date',
  'check',
  'payee',
  'category',
  'memo',
  'outflow',
  'inflow',
  'cleared',
];
export type RegisterSort = { key: RegisterColumn; dir: 'asc' | 'desc' };

export const NEWEST_FIRST: RegisterSort = { key: 'date', dir: 'desc' };
export const isNewestFirst = (s: RegisterSort) => s.key === 'date' && s.dir === 'desc';

/** Heads whose first click puts the most first: the newest, the largest, the highest flag (Red to Purple, none last), a reconciled row before a cleared one before an uncleared. */
const LARGEST_FIRST: RegisterColumn[] = ['date', 'outflow', 'inflow', 'flag', 'cleared'];

/** A sort kept from an earlier visit, if it names a column that still sorts. */
export const validSort = (s: unknown): RegisterSort | null => {
  const v = s as Partial<RegisterSort> | null;
  return v && SORTABLE.includes(v.key as RegisterColumn) && (v.dir === 'asc' || v.dir === 'desc')
    ? { key: v.key as RegisterColumn, dir: v.dir }
    : null;
};

export const sortedBy = (now: RegisterSort, key: RegisterColumn): RegisterSort =>
  now.key === key
    ? { key, dir: now.dir === 'asc' ? 'desc' : 'asc' }
    : { key, dir: LARGEST_FIRST.includes(key) ? 'desc' : 'asc' };

/**
 * `rows` (newest first, as the register keeps them) in the order asked for. A day's rows keep their order within it, and
 * oldest first is the whole register turned round. Outflow and Inflow sort by what is out or in, so a row with none of
 * either comes last; so does a blank payee, category, memo or check number.
 */
export function registerOrder(rows: Transaction[], sort: RegisterSort): Transaction[] {
  if (sort.key === 'date') return sort.dir === 'desc' ? rows : [...rows].reverse();
  const as: Sort = { key: sort.key, dir: sort.dir };
  return sortRows(rows, as, {
    account: (t) => t.accountName,
    check: (t) => t.checkNumber ?? '',
    payee: (t) => t.payee,
    category: (t) => t.category,
    memo: (t) => t.memo ?? '',
    outflow: (t) => (t.amount < 0 ? -t.amount : ''),
    inflow: (t) => (t.amount > 0 ? t.amount : ''),
    flag: (t) => (t.flag ? FLAGS.length - FLAGS.indexOf(t.flag as (typeof FLAGS)[number]) : 0),
    cleared: (t) => (t.reconciled ? 2 : t.cleared ? 1 : 0),
  });
}

/** What the selected rows add up to, summed in whole cents (paise) so the figure is exact: YNAB 4's Selected Total. */
export const selectedTotal = (rows: { amount: number }[], digits = 2): number => {
  const scale = 10 ** digits;
  return rows.reduce((sum, t) => sum + Math.round(t.amount * scale), 0) / scale || 0;
};

/** Shift-click: every row from `anchor` to `to` in the order shown, both ends in; just `to` when the anchor isn't listed. */
export function rangeBetween(ids: string[], anchor: string | null, to: string): string[] {
  const a = anchor === null ? -1 : ids.indexOf(anchor);
  const b = ids.indexOf(to);
  if (b < 0) return [];
  if (a < 0) return [to];
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}
