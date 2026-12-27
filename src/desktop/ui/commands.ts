// Commands sent from one part of the frame to what owns them, as Find to the page's search. Sent as window events, so a page that has the command answers and the bar needn't know
// which page is open. Find falls back to the page's first search or filter field (data-dd-find).
import { useSyncExternalStore } from 'react';

const FIND = 'dd-find';

/** Puts the cursor in the page's search: the page's own handler if it has one (the budget's folded search), else its field. */
export function find(): void {
  const asked = new Event(FIND, { cancelable: true });
  if (!window.dispatchEvent(asked)) return;
  const field = document.querySelector<HTMLInputElement>('[data-dd-find]');
  field?.focus();
  field?.select();
}

/** Whether the page has somewhere Find can go. */
export const canFind = (page: string): boolean => page === 'budget' || page === 'accounts' || page === 'payees' || page === 'schedules';

/** Answers Find on a page with its own search; returns the unsubscribe. */
export function onFind(open: () => void): () => void {
  const handle = (e: Event) => {
    e.preventDefault();
    open();
  };
  window.addEventListener(FIND, handle);
  return () => window.removeEventListener(FIND, handle);
}

// The sidebar's fold (App.tsx owns it): the app publishes whether it is folded away, and its button
// (SidebarToggle.tsx) and ⌘\ ask for it folded or open.
const SIDEBAR_FOLD = 'dd-sidebar-fold';
let folded = false;
const foldWatchers = new Set<() => void>();

export function publishSidebarFolded(on: boolean): void {
  folded = on;
  for (const w of foldWatchers) w();
}

/** Whether the sidebar is folded away. */
export function useSidebarFolded(): boolean {
  return useSyncExternalStore(
    (w) => {
      foldWatchers.add(w);
      return () => foldWatchers.delete(w);
    },
    () => folded,
  );
}

export function foldSidebar(on: boolean): void {
  window.dispatchEvent(new CustomEvent<boolean>(SIDEBAR_FOLD, { detail: on }));
}

export function onFoldSidebar(fold: (on: boolean) => void): () => void {
  const handle = (e: Event) => fold((e as CustomEvent<boolean>).detail);
  window.addEventListener(SIDEBAR_FOLD, handle);
  return () => window.removeEventListener(SIDEBAR_FOLD, handle);
}

// The budget's inspector, shown and hidden from the title bar: the budget publishes whether it is showing (null off the
// budget, where there is none and the button goes), and the button asks the budget to turn it over.
const INSPECTOR_TOGGLE = 'dd-inspector-toggle';
let inspectorShown: boolean | null = null;
const inspectorWatchers = new Set<() => void>();

export function publishInspectorShown(on: boolean | null): void {
  inspectorShown = on;
  for (const w of inspectorWatchers) w();
}

/** Whether the budget's inspector is showing; null when no page has one. */
export function useInspectorShown(): boolean | null {
  return useSyncExternalStore(
    (w) => {
      inspectorWatchers.add(w);
      return () => inspectorWatchers.delete(w);
    },
    () => inspectorShown,
  );
}

export function toggleInspector(): void {
  window.dispatchEvent(new Event(INSPECTOR_TOGGLE));
}

export function onToggleInspector(toggle: () => void): () => void {
  window.addEventListener(INSPECTOR_TOGGLE, toggle);
  return () => window.removeEventListener(INSPECTOR_TOGGLE, toggle);
}

// The most months the budget shows, chosen from the title bar: the budget publishes the choice, how many it shows now
// (fewer when the window is narrow) and how to change the choice; null off the budget, where the button goes.
export interface MonthsState {
  most: number;
  shown: number;
  choose: (n: number) => void;
}
let monthsState: MonthsState | null = null;
const monthsWatchers = new Set<() => void>();

export function publishMonths(state: MonthsState | null): void {
  monthsState = state;
  for (const w of monthsWatchers) w();
}

export function useMonths(): MonthsState | null {
  return useSyncExternalStore(
    (w) => {
      monthsWatchers.add(w);
      return () => monthsWatchers.delete(w);
    },
    () => monthsState,
  );
}

/** The id of the title bar's room for a page's own controls (Titlebar.tsx), which a page draws into with a portal. */
export const TITLEBAR_PAGE_SLOT = 'dd-titlebar-page';
