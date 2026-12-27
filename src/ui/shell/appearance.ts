// Applies the phone's look to the page: <html data-theme="light|dark">, which the stylesheets' colors are keyed to, and
// the status bar color. The choice itself is kept by the settings (src/engine/prefs); this module only paints it. "system"
// resolves to one of the two here, so the stylesheets never need a second copy of the dark colors under a media query.
import type { Appearance, Settings } from '../../engine/prefs';
import { PAGE_COLOUR } from '../../theme/palette';

export type Theme = 'light' | 'dark';

/** The status bar color of each theme: the palette's page colours (the light one is also the manifests' background_color, the launch screen). */
export const THEME_COLOR: Record<Theme, string> = PAGE_COLOUR;

const dark = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

function resolveTheme(choice: Appearance, systemIsDark: boolean): Theme {
  return choice === 'system' ? (systemIsDark ? 'dark' : 'light') : choice;
}

function apply(choice: Appearance, showStatusBar: (color: string) => void) {
  const theme = resolveTheme(choice, dark()?.matches ?? false);
  const root = document.documentElement;
  // iOS renders the other appearance for its app-switcher snapshot, so leaving and coming back flips the theme twice:
  // without this, rows with a pressed-state colour transition would fade back from light instead of snapping.
  if (root.dataset.theme !== theme) {
    root.dataset.themeSwitching = '';
    requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset.themeSwitching));
  }
  root.dataset.theme = theme;
  showStatusBar(THEME_COLOR[theme]);
}

/**
 * Paints the phone's choice now, again on every change, and again when the phone's own setting changes. The status bar
 * color goes to `showStatusBar`, which the iOS layer owns, so this module never writes the page's meta itself.
 */
export function startAppearance(settings: Settings, showStatusBar: (color: string) => void) {
  const paint = () => apply(settings.appearance.get(), showStatusBar);
  paint();
  settings.appearance.subscribe(paint);
  dark()?.addEventListener('change', () => {
    if (settings.appearance.get() === 'system') paint();
  });
}
