// The Hidden Categories row at the foot of the budget: its arrow is the only way to list the hidden categories (the
// View options menu's "Show hidden categories" is gone). A search lists the hidden ones it finds whatever the arrow says.

/** Whether the hidden categories are listed: the row is open, or a search is finding categories. */
export function hiddenListedOpen(rowOpen: boolean, search: string): boolean {
  return rowOpen || search.trim() !== '';
}

/**
 * What the Hidden row's arrow does. A click opens or shuts the row. ⌥-clicked, as any group's arrow: open, it shuts
 * every group and the row; shut, it opens the budget's own groups (Expand all), never the hidden ones.
 */
export function hiddenArrow(rowOpen: boolean, every: boolean): { foldAll: boolean } | { rowOpen: boolean } {
  return every ? { foldAll: rowOpen } : { rowOpen: !rowOpen };
}

/** Collapse all shuts the Hidden row with the groups; Expand all leaves it as it is. */
export function rowOpenAfterFoldAll(rowOpen: boolean, shut: boolean): boolean {
  return shut ? false : rowOpen;
}
