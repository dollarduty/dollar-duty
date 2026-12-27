// "Open to New Transaction" (Settings, phone only): when the entry sheet opens by itself. On a launch, once; and when the
// person comes back to the app after a while away, since a home-screen app on a phone is mostly resumed, not launched.
// A short trip away (to read an amount in the bank's app) never brings it up, and it never covers a sheet already up.
// Tapping Undo on a saved transaction's toast also opens it by itself, with the draft that was just saved (ReopenEntry).

/** How long the app must have been out of sight before coming back opens the entry sheet. */
export const AWAY_MS = 5 * 60 * 1000;

export { draftForUndo, type ReopenEntry, type SavedEntryDraft, takeSavedDraft } from '../../context/saved-entry';

export interface OpenToEntry {
  /** The setting. */
  on: boolean;
  /** When the app was last hidden (ms), or null when it has not been hidden since it launched. */
  hiddenAt: number | null;
  now: number;
  /** A sheet or dialog is already showing. */
  sheetOpen: boolean;
}

/** Whether coming back to the app should open the entry sheet. */
export function opensOnReturn({ on, hiddenAt, now, sheetOpen }: OpenToEntry): boolean {
  return on && !sheetOpen && hiddenAt !== null && now - hiddenAt >= AWAY_MS;
}

/** Whether a sheet or dialog is showing in `doc`: one of the app's sheets, or a popover drawn as a dialog. */
export function anySheetOpen(doc: Document): boolean {
  return doc.querySelector('ios-sheet, [role="dialog"]') !== null;
}
