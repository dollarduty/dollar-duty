// Cmd-Z and Cmd-Shift-Z over the budget's history (BudgetData.history, newest first): which entry undoOrRedo takes.
import type { HistoryRow } from '../../engine/budget/model';

type Row = Pick<HistoryRow, 'id' | 'undone' | 'blocked'>;

/**
 * Undo takes the newest change still in effect, past the ones already undone and the blocked ones (tried, and refused as
 * desktop changed the same thing since), so one that can't be taken back never keeps the ones before it from being undone.
 */
export function undoTarget(history: Row[]): string | null {
  return history.find((r) => !r.undone && !r.blocked)?.id ?? null;
}

/** Redo takes the change undone last: the oldest of the undone ones above the newest change still in effect, past the blocked ones as Undo goes. */
export function redoTarget(history: Row[]): string | null {
  let last: Row | null = null;
  for (const r of history) {
    if (r.blocked) continue;
    if (!r.undone) break;
    last = r;
  }
  return last?.id ?? null;
}

/**
 * Undo's or Redo's words on the budget's own button (BudgetPage), as Edit's item says them: what it takes back, then its
 * key, or that there is nothing to take back.
 */
export function undoButtonText(kind: 'Undo' | 'Redo', label: string | null, key: string): string {
  return label === null ? `Nothing to ${kind.toLowerCase()}` : `${kind} ${label} (${key})`;
}
