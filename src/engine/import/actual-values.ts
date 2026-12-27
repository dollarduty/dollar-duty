// The values of an Actual Budget export's rows, read the way Actual itself takes them.
import type { SqliteValue } from './sqlite';

/** A file or database that isn't an Actual Budget export (or is a damaged one). */
export class NotActualError extends Error {}

export type Row = Record<string, SqliteValue>;

export const str = (value: SqliteValue | undefined): string | null => {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  return null;
};
export const text = (value: SqliteValue | undefined): string => str(value) ?? '';
export const idOrNull = (value: SqliteValue | undefined): string | null => {
  const s = str(value);
  return s ? s : null;
};
export const int = (value: SqliteValue | undefined): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  return 0;
};
export const numberOrNull = (value: SqliteValue | undefined): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
export const bool = (value: SqliteValue | undefined): boolean => value === 1 || value === '1' || value === 'true';
/** Cleared unless it says not: the column's own default, which SQLite leaves out of rows older than the column. */
export const clearedOf = (row: Row): boolean => row.cleared == null || bool(row.cleared);
export const dateOf = (value: SqliteValue | undefined): string => {
  const s = str(value);
  if (!s) throw new NotActualError('An Actual transaction has no date.');
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  throw new NotActualError(`An Actual transaction has an unreadable date: ${s}.`);
};
export const monthOf = (value: SqliteValue | undefined, what: string): string => {
  const s = str(value);
  if (!s) throw new NotActualError(`An Actual ${what} has no month.`);
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  throw new NotActualError(`An Actual ${what} has an unreadable month: ${s}.`);
};
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const bySort = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};
export const bySortDesc = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
};
