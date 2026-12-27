// The look the person chose on this device (Settings › Appearance, shared with the phone page), painted as
// <html data-theme>, which theme.css keys Actual's dark colours to. "system" follows the OS, and follows it changing.
// The title bar's sun-and-moon button flips the look on screen (toggleAppearance); "Same as the system" stays in Settings.
import { useSyncExternalStore } from 'react';
import type { Settings } from '../../engine/prefs';

type Shown = 'light' | 'dark';
let shown: Shown = 'light';
let flip: (() => void) | null = null;
const watchers = new Set<() => void>();

export function startAppearance(settings: Settings): void {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const paint = () => {
    const choice = settings.appearance.get();
    const next: Shown = choice === 'system' ? (dark.matches ? 'dark' : 'light') : choice;
    if (root.dataset.theme && root.dataset.theme !== next) {
      // Every colour changes at once: no control fades through its hover or focus transition into the new look.
      root.setAttribute('data-theme-switching', '');
      requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-switching')));
    }
    root.dataset.theme = next;
    shown = next;
    // The window's own title bar (an installed window without the overlay) takes the page's colour, light or dark.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
    for (const w of watchers) w();
  };
  flip = () => settings.appearance.set(shown === 'dark' ? 'light' : 'dark');
  paint();
  settings.appearance.subscribe(paint);
  dark.addEventListener('change', paint);
}

/** Light or dark, as drawn now (the choice, or the system's when the choice is "system"). */
export const shownAppearance = (): Shown => shown;

/** Swaps to the other look and keeps it as this device's choice, over the system's. */
export function toggleAppearance(): void {
  flip?.();
}

/** The look drawn now, kept current for the title bar's button. */
export function useShownAppearance(): Shown {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    shownAppearance,
  );
}
