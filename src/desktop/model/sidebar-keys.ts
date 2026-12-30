// The sidebar's keys, as a source list's (Finder's, Mail's) and the ARIA tree pattern's: ↑ ↓ move between its rows,
// Home and End to the first and last, → opens a folded group and ← folds an open one, ← on an account goes to its group.
// In right-to-left a group opens the way the page reads, so ← and → swap. Shift+F10 (or the menu key) on an account opens
// Edit Account, as a right-click does: a Mac keyboard has no menu key, so Shift+F10 is the way there.

/** The row the keys are on: a group's head (open or folded), or a link (a page, an account). */
export type SideRow = { kind: 'head'; open: boolean } | { kind: 'link'; inGroup: boolean };

/** What a key does: focus another row, fold or open the group, go to the row's group, do what a right-click does (`menu`), or nothing. */
export type SideKey = { focus: number } | { toggle: true } | { parent: true } | { menu: true } | null;

export function sideKey(key: string, shift: boolean, rtl: boolean, at: number, count: number, row: SideRow): SideKey {
  if (key === 'ContextMenu' || (shift && key === 'F10'))
    return row.kind === 'link' && row.inGroup ? { menu: true } : null;
  if (shift) return null;
  const open = rtl ? 'ArrowLeft' : 'ArrowRight';
  const shut = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === 'ArrowDown') return at < count - 1 ? { focus: at + 1 } : null;
  if (key === 'ArrowUp') return at > 0 ? { focus: at - 1 } : null;
  if (key === 'Home') return count > 0 ? { focus: 0 } : null;
  if (key === 'End') return count > 0 ? { focus: count - 1 } : null;
  if (row.kind === 'head') {
    if (key === open) return row.open ? { focus: Math.min(at + 1, count - 1) } : { toggle: true };
    if (key === shut) return row.open ? { toggle: true } : null;
    return null;
  }
  if (key === shut && row.inGroup) return { parent: true };
  return null;
}
