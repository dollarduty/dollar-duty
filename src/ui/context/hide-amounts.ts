// Hide Amounts: every figure of the app hidden, for when someone can see the phone. One choice for every tab and sheet,
// kept on this phone and never written to the budget. The shell paints it on <html data-hide-amounts>, and one rule
// (src/styles/money.css) blurs every .money, as on the desktop (desktop/ui/amounts.ts). A sentence that holds a figure
// in plain text cannot be blurred in part, so it takes useMoneyWords' bullets.
import { useLayoutEffect, useSyncExternalStore } from 'react';
import type { Settings } from '../../engine/prefs';
import { useDevice } from '.';

/** What stands for a hidden figure in plain text. */
export const HIDDEN_FIGURE = '•••••';

const watchers = new Set<() => void>();
/** A choice this phone could not keep (storage full or blocked): it lasts until the page closes. */
const unkept = new WeakMap<Settings, boolean>();

const section = (settings: Settings) =>
  // Until it is first chosen here, what the Budget tab kept when the choice was its own, so hidden figures stay hidden.
  settings.section('hide-amounts', {
    on: settings.section('budget-tab', { hideAmounts: false }).get().hideAmounts === true,
  });

const read = (settings: Settings) => unkept.get(settings) ?? section(settings).get().on === true;

/** Whether every figure is hidden, and the switch for it. */
export function useHideAmounts(): [boolean, (on: boolean) => void] {
  const { settings } = useDevice();
  const hidden = useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => read(settings),
  );
  const hide = (on: boolean) => {
    unkept.delete(settings);
    section(settings).set({ on });
    if (read(settings) !== on) unkept.set(settings, on);
    for (const w of watchers) w();
  };
  return [hidden, hide];
}

/** Paints the choice on the page, before the first figure is drawn. The shell calls it once. */
export function usePaintHideAmounts(): void {
  const [hidden] = useHideAmounts();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-hide-amounts', hidden);
    return () => document.documentElement.removeAttribute('data-hide-amounts');
  }, [hidden]);
}

/** Writes a figure inside a sentence: as `format` does, or as bullets while amounts are hidden. */
export function useMoneyWords(format: (n: number) => string): (n: number) => string {
  const [hidden] = useHideAmounts();
  return hidden ? () => HIDDEN_FIGURE : format;
}
