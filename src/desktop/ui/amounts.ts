// Hide amounts (YNAB's, in its plan menu): every figure blurred, for a budget opened where someone can see the screen.
// A choice of this browser's, never the budget's: kept as the sidebar's folds are (data/choices.ts), and drawn by one
// rule on <html data-hide-amounts> (chrome.css), since every figure the desktop draws is a .money.
import { useSyncExternalStore } from 'react';
import { recalled, remember } from '../data/choices';

const KEY = 'dd.desktop.hideAmounts';
let hidden = recalled(KEY);
const watchers = new Set<() => void>();

function paint(): void {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-hide-amounts', hidden);
}
paint();

/** Whether the figures are hidden now. */
export const amountsHidden = (): boolean => hidden;

/** Hides or shows every figure, and keeps the choice in this browser. */
export function hideAmounts(on: boolean): void {
  hidden = on;
  remember(KEY, on);
  paint();
  for (const w of watchers) w();
}

/** Whether the figures are hidden, kept current for a menu that ticks it. */
export function useAmountsHidden(): boolean {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    amountsHidden,
  );
}
