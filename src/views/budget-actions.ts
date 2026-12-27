// The two ways into a budget that is not open yet: bring a new-YNAB budget over, or start a new one. Wherever a
// person chooses a budget (the desktop's budget menu and Open a budget card, the phone's Open Budgets and Settings)
// both are offered in this order and these words, and the first-launch empty state uses the same entries. Each view
// draws them in its own button or row style.
import { useCallback, useState } from 'react';

export type BudgetEntryKind = 'import' | 'new';

export interface BudgetEntry {
  kind: BudgetEntryKind;
  /** The button, menu item or row: what it does. */
  label: string;
  /** The form's own heading, in a card title or page heading. */
  heading: string;
}

export const BUDGET_ENTRIES: readonly BudgetEntry[] = [
  { kind: 'import', label: 'Import budget…', heading: 'Import budget' },
  { kind: 'new', label: 'New budget…', heading: 'New Budget' },
];

export function budgetEntry(kind: BudgetEntryKind): BudgetEntry {
  return BUDGET_ENTRIES.find((e) => e.kind === kind) ?? BUDGET_ENTRIES[0];
}

/** The entries a place offers, in the one order and words, paired with that screen's action for each. */
export function budgetEntries(
  actions: Partial<Record<BudgetEntryKind, () => void>>,
): (BudgetEntry & { onSelect: () => void })[] {
  return BUDGET_ENTRIES.flatMap((entry) => {
    const onSelect = actions[entry.kind];
    return onSelect ? [{ ...entry, onSelect }] : [];
  });
}

/** Which entry's form is open on a screen that shows it as an overlay or sheet page; null when none is. */
export function useBudgetEntry() {
  const [entry, setEntry] = useState<BudgetEntryKind | null>(null);
  const open = useCallback((kind: BudgetEntryKind) => setEntry(kind), []);
  const close = useCallback(() => setEntry(null), []);
  return { entry, open, close };
}
