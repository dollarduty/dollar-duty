// A narrow desktop window: 1100px wide or less, a laptop's window beside another, or a small screen.
// Registers drop the Memo column, so Payee, Category and the amounts keep
// their room. Read from the window, not a page, so every page agrees.
import { useSyncExternalStore } from 'react';

/** The widest window that is narrow, in CSS pixels. chrome.css and register.css use the same number. */
export const NARROW_WINDOW = 1100;

const QUERY = `(max-width: ${NARROW_WINDOW}px)`;

function subscribe(changed: () => void) {
  const list = matchMedia(QUERY);
  list.addEventListener('change', changed);
  return () => list.removeEventListener('change', changed);
}

/** Whether the window is narrow; redraws when it crosses the line. */
export function useNarrowWindow(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(QUERY).matches);
}
