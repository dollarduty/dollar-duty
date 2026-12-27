// The words of renaming and deleting a budget (Budgets.rename, Budgets.remove), the same on the phone and on desktop.

/** Under the name field: what a rename does to the budget's other devices. */
export const RENAME_NOTE =
  'The budget’s folder in Dropbox takes the new name. YNAB4 finds it there under that name: close the budget in YNAB4 before renaming it.';

/** What deleting `name` does, and what it costs when changes made here have not been synced yet (`waiting`, "2 changes"). */
export function deleteWords(name: string, waiting?: string): string[] {
  return [
    `“${name}” is deleted from Dropbox, for every device that uses it, YNAB4 included. Close it in YNAB4 first.`,
    'Dropbox keeps deleted files for a while: you can restore the folder from dropbox.com.',
    ...(waiting ? [`${waiting} not synced yet will be lost.`] : []),
  ];
}
