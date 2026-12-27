// The title bar sits above every page, but a page's own scroller can show a classic scrollbar inside its right edge, so
// the page's content ends that much further in. The shell measures the scrollbars its pages show and sets --dd-scrollbar
// on itself, so the title bar's controls can end where the content does (chrome.css).
// A scroller marked `data-scrollbar-in-padding` takes its scrollbar out of its own right padding instead (it gets its
// width as --dd-own-scrollbar), so its content ends where every page's does and the title bar does not move for it.
// A scroller whose scrollbar sits inside a card (the account register) is marked too, with no padding to take it from.
// So is the side panel's body (SidePanel.tsx): its scrollbar is beside its own content, not the page's.
import { type RefObject, useEffect } from 'react';

/** The widest scrollbar an element under `area` shows (0 when none does). An element's border is not scrollbar. */
function scrollbarWidth(area: HTMLElement): number {
  let widest = 0;
  // Not inside a table: no cell scrolls, and a register's thousands of cells were each asked for their style on every
  // change to the page.
  const boxes = document.createTreeWalker(area, NodeFilter.SHOW_ELEMENT, (el) =>
    el.parentElement?.closest('table') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  while (boxes.nextNode()) {
    const el = boxes.currentNode;
    if (!(el instanceof HTMLElement)) continue;
    const style = getComputedStyle(el);
    // Only a box that scrolls shows a scrollbar; an inline text box measures its text, not a bar.
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;
    // Sizes are rounded to whole pixels and borders may not be, so a gap under 2px is rounding, not a scrollbar.
    const border = (Number.parseFloat(style.borderLeftWidth) || 0) + (Number.parseFloat(style.borderRightWidth) || 0);
    const gap = el.offsetWidth - el.clientWidth - border;
    const width = gap >= 2 ? gap : 0;
    if (el.hasAttribute('data-scrollbar-in-padding')) {
      // Set only on a change: the page's own style is watched below, and an equal write would come back as a mutation.
      const own = `${width}px`;
      if (el.style.getPropertyValue('--dd-own-scrollbar') !== own) el.style.setProperty('--dd-own-scrollbar', own);
      // Its parent too, so a part beside it (the side panel's head and its close button) can end where its content does.
      const host = el.parentElement;
      if (host && host.style.getPropertyValue('--dd-own-scrollbar') !== own)
        host.style.setProperty('--dd-own-scrollbar', own);
      continue;
    }
    widest = Math.max(widest, width);
  }
  return widest;
}

export function useScrollbarInset(shell: RefObject<HTMLElement | null>, area: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = shell.current;
    const page = area.current;
    if (!root || !page) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = `${scrollbarWidth(page)}px`;
        if (root.style.getPropertyValue('--dd-scrollbar') !== width) root.style.setProperty('--dd-scrollbar', width);
      });
    };
    update();
    // Content changes (a list grows, a page is opened) can start or stop a scrollbar; the page's size changes move it.
    const mutations = new MutationObserver(update);
    mutations.observe(page, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] });
    const sizes = new ResizeObserver(update);
    sizes.observe(page, { box: 'content-box' });
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      sizes.disconnect();
    };
  }, [shell, area]);
}
