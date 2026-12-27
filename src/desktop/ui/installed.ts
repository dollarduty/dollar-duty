// Whether the desktop view is in its own window (installed from the browser) rather than a tab. A tab
// has the browser's own Back and Forward; the window has none, so the title bar draws its own there (PageNav.tsx).
import { useEffect, useState } from 'react';

/** Display modes without the browser's toolbar: the installed window, with or without its title bar overlaid. */
const OWN_WINDOW = '(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)';

interface Overlay extends EventTarget {
  visible: boolean;
}
const overlay = (): Overlay | undefined =>
  (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay;

export function inOwnWindow(): boolean {
  return (
    matchMedia(OWN_WINDOW).matches ||
    Boolean(overlay()?.visible) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Follows the window: Chrome's installed app can open a page in a tab, and its overlay switches on and off. */
export function useOwnWindow(): boolean {
  const [own, setOwn] = useState(inOwnWindow);
  useEffect(() => {
    const update = () => setOwn(inOwnWindow());
    const query = matchMedia(OWN_WINDOW);
    query.addEventListener('change', update);
    overlay()?.addEventListener('geometrychange', update);
    return () => {
      query.removeEventListener('change', update);
      overlay()?.removeEventListener('geometrychange', update);
    };
  }, []);
  return own;
}
