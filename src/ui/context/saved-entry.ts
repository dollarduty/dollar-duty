// A saved transaction's draft, kept beside its history entry so the toast's Undo can reopen the entry sheet with the
// values just entered (shell/toast.tsx, sheets/entry/add-transaction.tsx).
import type { Draft, Frequency, Transaction } from '../../engine/budget/model';

/** The draft a transaction was saved from, kept beside its history entry so its Undo can reopen the sheet with those values. */
export interface SavedEntryDraft {
  draft: Draft;
  /** The transaction the values edited as it was before, when an existing one was changed; null for a new transaction. */
  editing: Transaction | null;
  /** How often a new scheduled transaction comes; absent for one entered in the register. */
  repeat?: Frequency | null;
}

/** What the shell opens the entry sheet with after an Undo: the saved values, and the history entry they came from. */
export interface ReopenEntry extends SavedEntryDraft {
  entry: string;
}

/** The saved draft an Undo of `offer` should reopen with; none for a Redo, a delete, an edited schedule or anything else without one. */
export function draftForUndo(
  saved: ReadonlyMap<string, SavedEntryDraft>,
  offer: { label: 'Undo' | 'Redo'; entry: string },
): SavedEntryDraft | undefined {
  return offer.label === 'Undo' ? saved.get(offer.entry) : undefined;
}

/** Takes the saved draft once its Undo has gone through, so a second tap cannot reopen it again. */
export function takeSavedDraft(saved: Map<string, SavedEntryDraft>, entry: string): SavedEntryDraft | undefined {
  const found = saved.get(entry);
  if (found) saved.delete(entry);
  return found;
}
