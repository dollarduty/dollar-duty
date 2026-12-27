// The Budget tab's own choices, kept on this phone: its progress bars, hidden amounts and filter, and the groups folded
// away. The settings store keeps them under the tab's name and knows nothing of what they mean. Nothing here is written
// to the budget.

/** What the Budget tab keeps: the progress bars, hidden amounts, the filter, and the groups folded away by name. */
export interface TabChoices {
  bars: boolean;
  hideAmounts: boolean;
  filter: string;
  collapsed: string[];
}

/** The name the tab's choices are kept under, and what they are before anything is chosen. */
export const TAB_CHOICES = {
  name: 'budget-tab',
  defaults: { bars: true, hideAmounts: false, filter: 'all', collapsed: [] as string[] },
};

/** The choices as the store gives them back: a `collapsed` that is not a list is read as no groups folded away. */
export function readTabChoices(saved: Omit<TabChoices, 'collapsed'> & { collapsed: unknown }): TabChoices {
  return { ...saved, collapsed: Array.isArray(saved.collapsed) ? (saved.collapsed as string[]) : [] };
}
