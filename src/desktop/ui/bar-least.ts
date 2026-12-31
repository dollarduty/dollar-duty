// The frame's least width: what the title bar needs to hold all it holds whole, its budget name whole up to a cap, a
// page's own controls (the month strip, at its least) and the end's controls; and what a page's row of panes needs
// (data-least-row: the budget's months at one month's least beside the inspector at its own width; the Reports page's
// tabs on one line). The frame (App.tsx
// .dd-frame) is never narrower: in a narrower window the whole frame, title bar and page together, scrolls sideways
// under the pinned sidebar, and neither the title bar nor the row of panes scrolls or cuts anything off on its own. The
// panes keep their own scroll areas (the budget's months scroll under its names column), so there are two levels of
// sideways scroll, as YNAB's: the frame's and a pane's own.
import { type RefObject, useLayoutEffect } from 'react';

/** The most of the budget's name the start keeps whole, about 25 letters: a longer name is cut, its whole in the tooltip. */
export const NAME_CAP_REM = 16;

const px = (v: string) => Number.parseFloat(v) || 0;

/** The name's least: its words whole up to the cap, and what goes round them (padding, the caret). */
export function nameLeast(words: number, cap: number, around: number): number {
  return Math.ceil(Math.min(words, cap) + around);
}

/** The budget name button's least: its name stays whole up to NAME_CAP_REM (BudgetMenu.tsx). */
function nameButtonLeast(button: Element): number {
  const s = getComputedStyle(button);
  const file = button.querySelector('.dd-budget-file');
  let words = 0;
  if (file) {
    const range = document.createRange();
    range.selectNodeContents(file);
    words = range.getBoundingClientRect().width;
  }
  let around =
    px(s.paddingInlineStart) + px(s.paddingInlineEnd) + px(s.borderInlineStartWidth) + px(s.borderInlineEndWidth);
  for (const el of button.children) {
    if (el.classList.contains('dd-budget-path')) continue;
    const c = getComputedStyle(el);
    around += el.getBoundingClientRect().width + px(c.marginInlineStart) + px(c.marginInlineEnd);
  }
  return nameLeast(words, NAME_CAP_REM * px(getComputedStyle(document.documentElement).fontSize), around);
}

/** The start's least: Back and Forward, and the budget's name whole up to its cap. */
export function startLeast(start: Element): number {
  let sum = 0;
  for (const el of start.children) {
    const s = getComputedStyle(el);
    if (s.position === 'absolute' || s.position === 'fixed' || s.display === 'none') continue;
    const width = el.classList.contains('dd-budget-name') ? nameButtonLeast(el) : el.getBoundingClientRect().width;
    sum += width + px(s.marginInlineStart) + px(s.marginInlineEnd);
  }
  return Math.ceil(sum);
}

/** What a row of controls holds: each child's width and margins and the gaps between them, skipping the unseen and the
 *  taken out of the flow. */
export function heldWidth(row: Element): number {
  const gap = px(getComputedStyle(row).columnGap);
  let sum = 0;
  let held = 0;
  for (const el of row.children) {
    const box = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (!box.width || s.position === 'absolute' || s.position === 'fixed') continue;
    sum += box.width + px(s.marginInlineStart) + px(s.marginInlineEnd);
    held++;
  }
  return Math.ceil(sum + gap * Math.max(0, held - 1));
}

/** What the middle holds at its least: each control's least width where it sets one (the month strip), else its width. */
function middleLeast(slot: Element): number {
  let sum = 0;
  for (const el of slot.children) {
    const s = getComputedStyle(el);
    const least = px(s.minWidth) || el.getBoundingClientRect().width;
    sum += least + px(s.marginInlineStart) + px(s.marginInlineEnd);
  }
  return Math.ceil(sum);
}

/** The title bar's least width: its padding, the two gaps, the middle's least, the start's least and the end's controls.
 *  A page's controls are centred while the bar has room for it; in a narrower one they give up the centre before the
 *  frame scrolls (chrome.css .dd-titlebar), so a half-width window shows the whole bar. */
export function barLeast(bar: HTMLElement): number {
  const s = getComputedStyle(bar);
  const first = bar.querySelector(':scope > .dd-titlebar-start');
  const start = first ? startLeast(first) : 0;
  const slot = bar.querySelector(':scope > .dd-titlebar-page');
  const end = bar.querySelector(':scope > .dd-titlebar-end');
  const ends = end ? heldWidth(end) : 0;
  const middle = slot ? middleLeast(slot) : 0;
  return Math.ceil(px(s.paddingInlineStart) + px(s.paddingInlineEnd) + 2 * px(s.columnGap) + start + ends + middle);
}

/** A pane's least width: one that grows into the room left (the budget's months) gives way to its min-width, with its
 *  border and padding where that leaves them out; one that keeps a width of its own (the inspector) keeps it. */
function boxLeast(el: Element): number {
  const s = getComputedStyle(el);
  const min = px(s.minWidth);
  if (!min || !px(s.flexGrow)) return el.getBoundingClientRect().width;
  return s.boxSizing === 'border-box'
    ? min
    : min +
        px(s.paddingInlineStart) +
        px(s.paddingInlineEnd) +
        px(s.borderInlineStartWidth) +
        px(s.borderInlineEndWidth);
}

/** What a row of panes needs at its least: its padding, and each pane's least and margins, skipping those floated over it. */
export function rowLeast(row: Element): number {
  const own = getComputedStyle(row);
  let sum = px(own.paddingInlineStart) + px(own.paddingInlineEnd);
  for (const el of row.children) {
    const s = getComputedStyle(el);
    if (s.position === 'absolute' || s.position === 'fixed' || s.display === 'none') continue;
    sum += boxLeast(el) + px(s.marginInlineStart) + px(s.marginInlineEnd);
  }
  return Math.ceil(sum);
}

/** The frame's least: its title bar's, or its row of panes' beside what the frame holds around the row (the sidebar in
 *  the installed window), whichever is more. */
export function frameLeast(frame: HTMLElement): number {
  const bar = frame.querySelector<HTMLElement>(':scope .dd-titlebar');
  const row = frame.querySelector<HTMLElement>(':scope [data-least-row]');
  const around = row ? frame.getBoundingClientRect().width - row.getBoundingClientRect().width : 0;
  return Math.max(bar ? barLeast(bar) : 0, row ? Math.ceil(around + rowLeast(row)) : 0);
}

/** Keeps `frame` at least as wide as its title bar and its row of panes need, as what they hold comes and goes. */
export function useBarLeast(frame: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const host = frame.current;
    if (!host) return;
    let watched: Element[] = [];
    const sizes = new ResizeObserver(() => measure());
    const watch = () => {
      const bar = host.querySelector(':scope .dd-titlebar');
      const row = host.querySelector(':scope [data-least-row]');
      const next = [
        ...(bar
          ? [
              bar,
              ...bar.querySelectorAll(
                ':scope > .dd-titlebar-start > *, :scope > .dd-titlebar-page > *, :scope > .dd-titlebar-end > *',
              ),
            ]
          : []),
        ...(row ? [row, ...row.children] : []),
      ];
      for (const el of watched) if (!next.includes(el)) sizes.unobserve(el);
      for (const el of next) if (!watched.includes(el)) sizes.observe(el, { box: 'border-box' });
      watched = next;
    };
    const measure = () => {
      // The start's column is never under its least (chrome.css .dd-titlebar), so the name is never cut short of it.
      const bar = host.querySelector<HTMLElement>(':scope .dd-titlebar');
      const first = bar?.querySelector(':scope > .dd-titlebar-start');
      if (bar && first) {
        const now = `${startLeast(first)}px`;
        if (bar.style.getPropertyValue('--dd-start-least') !== now) bar.style.setProperty('--dd-start-least', now);
      }
      const least = frameLeast(host);
      const was = host.style.getPropertyValue('min-width');
      const now = least ? `${least}px` : '';
      if (was !== now) host.style.setProperty('min-width', now);
    };
    // Controls and panes come and go (the strip with the Budget page, Sync's words, a problem's mark, the inspector, a
    // page opened): watch what is there now. Only changes to the bar or to which rows and panes there are count, not
    // the rows of a table, and once a frame at most.
    let queued = 0;
    // A renamed budget changes only its name's text.
    const counts = (r: MutationRecord) =>
      (r.type === 'characterData' && Boolean(r.target.parentElement?.closest('.dd-titlebar'))) ||
      (r.target instanceof Element && (r.target.closest('.dd-titlebar') || r.target.hasAttribute('data-least-row'))) ||
      [...r.addedNodes, ...r.removedNodes].some(
        (n) =>
          n instanceof Element && (n.matches('[data-least-row], .dd-titlebar') || n.querySelector('[data-least-row]')),
      );
    const tree = new MutationObserver((records) => {
      if (queued || !records.some(counts)) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        watch();
        measure();
      });
    });
    tree.observe(host, { childList: true, characterData: true, subtree: true });
    watch();
    measure();
    return () => {
      cancelAnimationFrame(queued);
      sizes.disconnect();
      tree.disconnect();
    };
  }, [frame]);
}
