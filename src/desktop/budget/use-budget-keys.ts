// The Budget page's keys, outside text fields and menus.
import { useEffect, useRef } from 'react';
import { addMonths } from '../../engine/budget/model';
import { budgetViewKey, type Command } from '../model/menubar';
import type { CategorySearch } from './use-category-search';
import type { useInspecting } from './use-inspecting';
import type { Listed } from './use-listed';
import type { ShownMonths } from './use-shown-months';

export function useBudgetKeys(
  shown: ShownMonths,
  { chooseHidden, showHidden }: Listed,
  { openSearch }: CategorySearch,
  { picked, setPicked }: ReturnType<typeof useInspecting>,
) {
  const { first, thisMonth, setWanted, setMost } = shown;
  // Actual's keys: left and right step a month, 0 goes back to this one (outside text fields and menus). ⌘F and / go to
  // the categories' search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // A checkbox takes no typing: from one, the page's keys still work (Escape lets go of what is picked).
      const typing =
        t &&
        ((t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'checkbox') ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable ||
          t.closest('[role="menu"],[role="dialog"]'));
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openSearch();
        return;
      }
      // A key another control took (the sidebar's ← → fold its groups) is not the page's.
      if (e.metaKey || e.ctrlKey || e.altKey || typing || e.defaultPrevented) return;
      // The grid's arrows are the grid's: from a figure or a row's button they move within the table (or do nothing, as
      // YNAB's do), never the month, which would unmount the focused figure and drop the keyboard's place.
      if (e.key.startsWith('Arrow') && t?.closest('[data-budget-row]')) return;
      // Escape lets go of the categories picked, as new YNAB's does, before it shuts the inspector (SidePanel).
      if (e.key === 'Escape' && picked.length && !t?.closest('.dd-panel')) setPicked([]);
      else if (e.key === 'ArrowLeft') setWanted(addMonths(first, -1));
      else if (e.key === 'ArrowRight') setWanted(addMonths(first, 1));
      else if (e.key === '0') setWanted(thisMonth);
      else if (e.key === '/') openSearch();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [first, thisMonth, openSearch, picked.length, setPicked, setWanted]);

  // The budget's view keys: ⇧⌘. for the hidden categories (as Finder's hidden files), ⌥⌘1 to 3 for how many months.
  const viewChoice = (c: Command) => {
    if (c === 'budget-hidden') chooseHidden(!showHidden);
    else setMost(Number(c.slice('budget-months-'.length)));
  };
  const latestChoice = useRef(viewChoice);
  latestChoice.current = viewChoice;
  useEffect(() => {
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const onKey = (e: KeyboardEvent) => {
      const c = budgetViewKey(e, mac);
      if (!c) return;
      e.preventDefault();
      latestChoice.current(c);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
