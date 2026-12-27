import { useEffect, useState } from 'react';
import type { Settings } from '../../engine/prefs';

/** The page's theme as appearance.ts painted it. */
const isDark = () => document.documentElement.dataset.theme === 'dark';

/**
 * Whether the page is dark, and the switch to the other look: the same setting as Settings › Appearance, so the app opens
 * in the look picked. Re-read after the setting or the system's appearance changes (both painted first, as
 * startAppearance subscribed before this did).
 */
export function useDark({ appearance }: Pick<Settings, 'appearance'>): [dark: boolean, toggle: () => void] {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const sync = () => setDark(isDark());
    const stop = appearance.subscribe(sync);
    const system = matchMedia('(prefers-color-scheme: dark)');
    system.addEventListener('change', sync);
    return () => {
      stop();
      system.removeEventListener('change', sync);
    };
  }, [appearance]);
  return [dark, () => appearance.set(isDark() ? 'light' : 'dark')];
}
