// The dock at the foot of the signed-in screen that holds the tab bar. A tab's one action (the + for a new transaction)
// is put there, beside the tab bar, as iOS 26 sets a tab bar's one action apart, so it covers no row.
import { createContext } from 'react';

/** The dock's element, once it is on the page; null without one (a tab shown on its own). */
export const Dock = createContext<HTMLElement | null>(null);
