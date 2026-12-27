// A transaction added from the register's new row, kept beside its history entry so that undoing it reopens the row
// with what was typed, as the phone's toast Undo reopens its entry sheet (ui/context/saved-entry.ts). The undo itself
// still takes the transaction out; the reopened row is only a draft, and saving it adds a new transaction.
import type { NewRow } from './register';

/** A row as it was added, and the register it was added from ('all' or an account's id). */
export interface AddedRow {
  row: NewRow;
  page: string;
}

/** A reopened row: what to show, and the history entry whose undo brought it back. */
export interface Reopen extends AddedRow {
  entry: string;
}

const added = new Map<string, AddedRow>();
let pending: Reopen | null = null;
/** The reopened row's entry once its draft is shown, so a Redo of that entry can close it. */
let shown: string | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

/** Remembers the row a history entry added. */
export function rememberAdd(entry: string, row: AddedRow): void {
  added.set(entry, row);
}

/** The budget reports `entry` undone: its row, if one was added, waits to reopen. It stays remembered, so undoing again after a Redo reopens it again. */
export function undone(entry: string): Reopen | null {
  const found = added.get(entry);
  if (!found) return null;
  pending = { ...found, entry };
  tell();
  return pending;
}

/** The budget reports `entry` redone: a reopened draft of it closes, the transaction being back. */
export function redone(entry: string): void {
  if (pending?.entry === entry) pending = null;
  if (shown === entry) shown = null;
  tell();
}

/** The row waiting to reopen in register `page`, taken so it opens once. */
export function takeReopen(page: string): Reopen | null {
  if (!pending || pending.page !== page) return null;
  const r = pending;
  pending = null;
  shown = r.entry;
  return r;
}

/** Whether the draft reopened for `entry` is still the one to show (no Redo has brought the transaction back). */
export function stillReopened(entry: string): boolean {
  return shown === entry;
}

export function watchReopen(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** For tests. */
export function resetUndoneAdds(): void {
  added.clear();
  pending = null;
  shown = null;
}
