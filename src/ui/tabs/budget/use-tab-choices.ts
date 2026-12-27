// What the Budget tab remembers on this device: the filter, the progress bars, and which groups are shut.
import { useEffect, useRef, useState } from 'react';
import { useDevice } from '../../context';
import { useHideAmounts } from '../../context/hide-amounts';
import { type BudgetPrefs, readPrefs } from './budget-view';
import { readTabChoices, TAB_CHOICES } from './tab-choices';

export function useTabChoices() {
  const { settings } = useDevice();
  // The tab's choices are their own section of the settings; a write keeps the rest of them as they were.
  const tabChoices = settings.section(TAB_CHOICES.name, TAB_CHOICES.defaults);
  const [kept, setPrefs] = useState<BudgetPrefs>(() => readPrefs(readTabChoices(tabChoices.get())));
  // Hiding amounts is the whole app's choice; the tab's rows also draw bullets, so what a screen reader says hides them too.
  const hideAmounts = useHideAmounts();
  const prefs = { ...kept, hideAmounts: hideAmounts[0] };
  const changePrefs = (change: Partial<BudgetPrefs>) => {
    const next = { ...prefs, ...change };
    setPrefs(next);
    tabChoices.set({ ...readTabChoices(tabChoices.get()), ...next });
  };
  // Another device's choice of progress bars, come with the budget.
  useEffect(
    () => settings.shared.onAdopted(() => setPrefs((p) => ({ ...p, bars: settings.shared.get().bars }))),
    [settings],
  );
  const [collapsed, setCollapsed] = useState(() => new Set(readTabChoices(tabChoices.get()).collapsed));
  // Two taps before a re-render must both build on the set the first tap left, so a toggle reads the latest value here.
  const latestCollapsed = useRef(collapsed);
  const changeCollapsed = (next: Set<string>) => {
    latestCollapsed.current = next;
    setCollapsed(next);
    tabChoices.set({ ...readTabChoices(tabChoices.get()), collapsed: [...next] });
  };
  const toggleGroup = (group: string) => {
    const next = new Set(latestCollapsed.current);
    if (!next.delete(group)) next.add(group);
    changeCollapsed(next);
  };
  return { hideAmounts, prefs, changePrefs, collapsed, changeCollapsed, toggleGroup };
}
