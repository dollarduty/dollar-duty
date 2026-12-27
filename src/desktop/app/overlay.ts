// The installed window's title bar. Installed from Chrome or Edge, the desktop's manifest asks for
// the window controls overlaid on the page (display_override), and the person can switch it on and off from the
// window. While it is on, this marks <html data-overlay> and says how much room the window's own controls take at
// each side and how tall the bar is, for chrome.css; the sidebar's top and the title bar's empty space then drag the
// window. Anywhere else (a browser tab, Safari's Add to Dock window) the API is absent and nothing changes.

interface Rect {
  x: number;
  width: number;
  height: number;
}

export interface WindowControlsOverlay extends EventTarget {
  visible: boolean;
  getTitlebarAreaRect(): Rect;
}

export function startOverlay(
  root: HTMLElement,
  wco: WindowControlsOverlay | undefined,
  windowWidth: () => number,
): void {
  if (!wco) return;
  const paint = () => {
    const area = wco.getTitlebarAreaRect();
    if (!wco.visible || area.height <= 0) {
      delete root.dataset.overlay;
      for (const p of ['--dd-bar-left', '--dd-bar-right', '--dd-bar-height']) root.style.removeProperty(p);
      return;
    }
    root.dataset.overlay = '';
    root.style.setProperty('--dd-bar-left', `${Math.max(0, area.x)}px`);
    root.style.setProperty('--dd-bar-right', `${Math.max(0, windowWidth() - area.x - area.width)}px`);
    root.style.setProperty('--dd-bar-height', `${area.height}px`);
  };
  paint();
  wco.addEventListener('geometrychange', paint);
}
