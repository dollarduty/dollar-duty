// The side panel's width (ui/SidePanel.tsx: the budget's inspector, a loan's payoff), set by dragging its edge, as new
// YNAB's inspector is: one width for both, kept per browser, at least SIDE_PANEL_MIN and at most half the room it shares
// with the page beside it (YNAB keeps its inspector between a quarter and a half of it). The panel sits at the reading
// end, so its edge widens it as it moves toward the start: left in left-to-right, right in right-to-left. The arrow keys move the edge a step, Home and End to its least and most, and a double-click (or Enter)
// goes back to the default.

/**
 * In CSS pixels. The default is the stylesheet's (chrome.css .dd-panel), so it is left to it (null) until moved. The
 * least keeps the month summary's labels on one line beside their amounts ("Left over from last month" with $382.35
 * wrapped at 260px, "Assigned Last Month" was cut short), and a narrower width kept from before is drawn at it.
 */
export const SIDE_PANEL_MIN = 300;
/**
 * Its most width, whatever the room, at the default text size (16px root): its widest line whole and no more. That is
 * the longest label it always shows ("Reset Assigned Amounts", 151px at its 13px) and the widest amount it must show
 * whole (−$1,000,000,000.00, 129px), the 8px between them and its own and its card's padding (70px): 358px. Wider only
 * pushes each label and its amount further apart. In rem (chrome.css .dd-panel, PanelEdge.tsx), so it grows with the
 * reader's text size. YNAB stops only at half, so a wide window gets a 700px panel there.
 */
export const SIDE_PANEL_MAX = 360;
/** The same in rem, for the stylesheet and for a root text size other than 16px. */
export const SIDE_PANEL_MAX_REM = SIDE_PANEL_MAX / 16;
/** The most share it takes of the room it shares with the page beside it. */
export const SIDE_PANEL_MOST_SHARE = 0.5;
/** One arrow key's step. */
export const SIDE_PANEL_STEP = 16;

export const SIDE_PANEL_WIDTH_KEY = 'dd.desktop.sidePanelWidth';

/**
 * Its most width, with `room` the page's and its own width together: SIDE_PANEL_MAX or half of it, and never so much that the page beside
 * it is narrower than `page` (the budget: one whole month, BudgetPage --dd-page-least), so widening it never cuts off a
 * figure. Where even its least leaves the page short, it keeps its least and the page scrolls sideways.
 */
export const panelMost = (room: number, page = 0, most = SIDE_PANEL_MAX): number =>
  Math.max(SIDE_PANEL_MIN, Math.min(most, Math.floor(room * SIDE_PANEL_MOST_SHARE), Math.floor(room - page)));

/** A width within the least and most, in whole pixels. */
export const clampPanel = (w: number, room: number, page = 0, most = SIDE_PANEL_MAX): number =>
  Math.round(Math.min(panelMost(room, page, most), Math.max(SIDE_PANEL_MIN, w)));

/** The kept width, or null (the default) for none or one that isn't a width. Clamped when drawn, as the room changes. */
export function storedPanelWidth(text: string | null): number | null {
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? Math.max(SIDE_PANEL_MIN, Math.round(n)) : null;
}

/** Where a drag leaves it: started at `startX` with it `start` wide, now at `x`. */
export function dragPanel(
  start: number,
  startX: number,
  x: number,
  rtl: boolean,
  room: number,
  page = 0,
  most = SIDE_PANEL_MAX,
): number {
  return clampPanel(start + (rtl ? x - startX : startX - x), room, page, most);
}

/** What a key on the edge does: a new width, 'reset' to the default, or null when the key isn't the edge's. */
export function keyPanel(
  width: number,
  key: string,
  rtl: boolean,
  room: number,
  page = 0,
  most = SIDE_PANEL_MAX,
): number | 'reset' | null {
  const wider = rtl ? 'ArrowRight' : 'ArrowLeft';
  const narrower = rtl ? 'ArrowLeft' : 'ArrowRight';
  if (key === wider) return clampPanel(width + SIDE_PANEL_STEP, room, page, most);
  if (key === narrower) return clampPanel(width - SIDE_PANEL_STEP, room, page, most);
  if (key === 'Home') return SIDE_PANEL_MIN;
  if (key === 'End') return panelMost(room, page, most);
  if (key === 'Enter') return 'reset';
  return null;
}
