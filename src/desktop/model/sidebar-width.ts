// The sidebar's width, set by dragging its edge (Overleaf's pane dividers): kept per browser, between a least and a most
// width; dragged narrower than the fold, it folds away, as Overleaf's panes collapse. The arrow keys move the edge
// a step, Home and End to its least and most, and a double-click (or Enter) goes back to the default. In right-to-left the
// sidebar is on the right, so the edge moves the other way.

/**
 * In CSS pixels. The default is the stylesheet's 16.25rem (260px, YNAB's), so it is left to the stylesheet (null) until
 * the edge is moved. Never narrower than that either (YNAB's least): below it a group's name and its total crowd each
 * other out at the sidebar's 16px.
 */
export const SIDEBAR_MIN = 260;
export const SIDEBAR_MAX = 420;
/** Dragged narrower than this, the sidebar folds away. */
export const SIDEBAR_FOLD = 150;
/** One arrow key's step. */
export const SIDEBAR_STEP = 16;

export const SIDEBAR_WIDTH_KEY = 'dd.desktop.sidebarWidth';

/** A width within the least and most, in whole pixels. */
export const clampWidth = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

/** The kept width, or null (the default) for none or one that isn't a width. */
export function storedWidth(text: string | null): number | null {
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? clampWidth(n) : null;
}

/**
 * Where a drag leaves the sidebar: started at `startX` with the sidebar `start` wide, now at `x`. 'fold' when it is
 * narrower than the fold. In right-to-left the sidebar grows as the pointer moves left.
 */
export function dragWidth(start: number, startX: number, x: number, rtl: boolean): number | 'fold' {
  const w = start + (rtl ? startX - x : x - startX);
  return w < SIDEBAR_FOLD ? 'fold' : clampWidth(w);
}

/** What a key on the edge does: a new width, 'reset' to the default, or null when the key isn't the edge's. */
export function keyWidth(width: number, key: string, rtl: boolean): number | 'reset' | null {
  const wider = rtl ? 'ArrowLeft' : 'ArrowRight';
  const narrower = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === wider) return clampWidth(width + SIDEBAR_STEP);
  if (key === narrower) return clampWidth(width - SIDEBAR_STEP);
  if (key === 'Home') return SIDEBAR_MIN;
  if (key === 'End') return SIDEBAR_MAX;
  if (key === 'Enter') return 'reset';
  return null;
}
