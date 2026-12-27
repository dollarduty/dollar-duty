// The register's keys, as YNAB 4 answers them: C marks the
// selected rows cleared or uncleared, ⌘K approves them, ⌘N (or ⌘ and the keypad's .) starts a new transaction, Delete deletes them (and Backspace
// on a Mac), ⌘A selects every row. Escape, ours, lets go of the selection; M, ⇧U, ⇧D and ⇧T are YNAB web's. ⌘ is Ctrl away from a Mac. Plain keys and ⌘A leave a field being typed in alone.

export type RegisterCommand =
  | 'toggle-cleared'
  | 'approve'
  | 'new'
  | 'delete'
  | 'select-all'
  | 'deselect'
  | 'match'
  | 'unmatch'
  | 'duplicate'
  | 'recurring'
  | 'edit';

type Key = { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean };

/** The register command a key press asks for, or null. `typing`: the key went to a field being typed in. */
export function registerKey(e: Key, mac: boolean, typing: boolean): RegisterCommand | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
  if (mod && !e.altKey) {
    // The keypad's . as YNAB 4's NUMPAD_DECIMAL; ⌘. (the inspector's key) is the other row of keys.
    const k = e.code === 'NumpadDecimal' ? 'keypad.' : e.key.toLowerCase();
    if (k === 'c' && e.shiftKey) return 'toggle-cleared';
    if (e.shiftKey) return null;
    if (k === 'k') return 'approve';
    if (k === 'n' || k === 'keypad.') return 'new';
    if (typing) return null;
    if (k === 'a') return 'select-all';
    if (k === 'delete' || k === 'backspace') return 'delete';
    return null;
  }
  if (!plain || typing) return null;
  // F2 and Enter edit the one selected row.
  if (!e.shiftKey && (e.key === 'F2' || e.key === 'Enter')) return 'edit';
  if (!e.shiftKey && e.key.toLowerCase() === 'c') return 'toggle-cleared';
  if (e.key === 'Escape' && !e.shiftKey) return 'deselect';
  // The web register's letters beside its More menu's items: M Match, ⇧U Unmatch, ⇧D Duplicate, ⇧T Make Repeating.
  const letter = e.key.toLowerCase();
  if (!e.shiftKey && letter === 'm') return 'match';
  if (e.shiftKey && letter === 'u') return 'unmatch';
  if (e.shiftKey && letter === 'd') return 'duplicate';
  if (e.shiftKey && letter === 't') return 'recurring';
  if (e.key === 'Delete' || (mac && e.key === 'Backspace')) return 'delete';
  return null;
}

/**
 * What Mark as Cleared does to the selected rows: reconciled rows stay as they are; if every other row is cleared they are
 * all marked uncleared, otherwise all cleared (which approves them). Null when every row is reconciled.
 */
export function clearedToggle(rows: { cleared: boolean; reconciled: boolean }[]): boolean | null {
  const open = rows.filter((r) => !r.reconciled);
  if (!open.length) return null;
  return !open.every((r) => r.cleared);
}
