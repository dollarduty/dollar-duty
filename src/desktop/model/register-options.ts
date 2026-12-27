// The desktop register's two Toolkit for YNAB options, kept in this browser's preferences and set on Settings' Register
// card. Both default off, matching Dollar Duty's existing register and Toolkit's own defaults: Enter starts another new
// row (as YNAB 4 and Actual do), and selected rows stay selected after a save. Adapted from Toolkit for YNAB (MIT):
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/accounts/change-enter-behavior/ and
// accounts/deselect-transactions-on-save/; we do not copy its DOM hooks.

/** What Enter in the new-transaction row does: start another row, or save and close the row. */
export function enterBehavior(saveOnEnter: boolean): 'another' | 'save' {
  return saveOnEnter ? 'save' : 'another';
}

/** Whether a saved change clears the register's selected rows. */
export function clearsSelectionOnSave(saved: boolean, deselectOnSave: boolean): boolean {
  return saved && deselectOnSave;
}
