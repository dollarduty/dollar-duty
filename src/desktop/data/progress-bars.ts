// The Budget tab's progress bars are one choice for both views: the phone keeps it in its settings section
// ('budget-tab', src/ui/tabs/budget/tab-choices.ts), and the desktop reads and sets the same one. The section keeps only
// the keys its defaults name, so every key the phone keeps is named here too; test/desktop/budget-layout.test.ts holds
// the two lists equal, so a save here never drops one of the phone's.
import { useEffect, useState } from 'react';
import { isViewChoice, type ViewChoice } from '../../engine/budget/plan';
import { useDevice } from './context';

export const BUDGET_TAB = {
  name: 'budget-tab',
  defaults: { bars: true, hideAmounts: false, filter: 'all', collapsed: [] as string[] },
};

/** The Budget tab's filter or custom view, kept with the phone's (budget-view.ts's words and choices): which categories are in view. */
export function useBudgetFilter(): [ViewChoice, (filter: ViewChoice) => void] {
  const { settings } = useDevice();
  const section = settings.section(BUDGET_TAB.name, BUDGET_TAB.defaults);
  const [filter, setFilter] = useState<ViewChoice>(() => {
    const saved = section.get().filter;
    return isViewChoice(saved) ? saved : 'all';
  });
  const change = (next: ViewChoice) => {
    setFilter(next);
    section.set({ ...section.get(), filter: next });
  };
  return [filter, change];
}

/** Whether categories show their progress bars, and the way to change it, kept with the phone's choice. */
export function useProgressBars(): [boolean, (on: boolean) => void] {
  const { settings } = useDevice();
  const section = settings.section(BUDGET_TAB.name, BUDGET_TAB.defaults);
  const [bars, setBars] = useState(() => section.get().bars === true);
  useEffect(() => settings.shared.onAdopted(() => setBars(settings.shared.get().bars)), [settings]);
  const change = (on: boolean) => {
    setBars(on);
    section.set({ ...section.get(), bars: on });
  };
  return [bars, change];
}
