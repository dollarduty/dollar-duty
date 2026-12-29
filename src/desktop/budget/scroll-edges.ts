// The budget's edge cues: where the months are scrolled sideways, a soft shade along the pinned names column's edge says
// months lie under it, and one along the far edge says more lie past it. YNAB's table gives no sign of either. The page
// that scrolls (.dd-budget-page) sets them on its pane (budget.css .dd-edge-shade), with where they go: the names
// column's edge and the sideways scrollbar's height, so neither shade lies over the scrollbar.
import { type RefObject, useLayoutEffect } from 'react';

/** Whether months lie under the names (start) and past the far edge (end). `scrollLeft` is negative in a right-to-left
 *  page in today's browsers, so only its size counts. A pixel's slack, for zoomed pages' fractional scroll. */
export function scrollEdges(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
): { start: boolean; end: boolean } {
  const scrolled = Math.abs(scrollLeft);
  return { start: scrolled > 1, end: scrollWidth - clientWidth - scrolled > 1 };
}

/** Keeps the pane's data-edge-start, data-edge-end, --dd-names-edge and --dd-hbar up to date as the page scrolls and resizes. */
export function useScrollEdges(page: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const scroller = page.current;
    const pane = scroller?.parentElement;
    if (!scroller || !pane) return;
    const flag = (name: string, on: boolean) => {
      if (pane.hasAttribute(name) !== on) pane.toggleAttribute(name, on);
    };
    const set = (name: string, value: string) => {
      if (pane.style.getPropertyValue(name) !== value) pane.style.setProperty(name, value);
    };
    const read = () => {
      const edges = scrollEdges(scroller.scrollLeft, scroller.scrollWidth, scroller.clientWidth);
      flag('data-edge-start', edges.start);
      flag('data-edge-end', edges.end);
    };
    const size = () => {
      // Everything read before anything is written, so the page is laid out once.
      const corner = scroller.querySelector('.dd-corner');
      const names = corner ? corner.getBoundingClientRect().width : 0;
      const bar = Math.max(0, scroller.offsetHeight - scroller.clientHeight);
      const sideways = scroller.scrollWidth > scroller.clientWidth;
      read();
      // The table inherits it, so writing it restyles every cell; only a page that scrolls sideways shows what reads it.
      if (sideways) set('--dd-names-edge', `${names}px`);
      set('--dd-hbar', `${bar}px`);
    };
    size();
    const sizes = new ResizeObserver(size);
    sizes.observe(scroller, { box: 'content-box' });
    // The names column too: it can widen or narrow while the table keeps its width, the months giving or taking the room.
    for (const el of [scroller.querySelector('table'), scroller.querySelector('.dd-corner')])
      if (el) sizes.observe(el, { box: 'border-box' });
    scroller.addEventListener('scroll', read, { passive: true });
    return () => {
      sizes.disconnect();
      scroller.removeEventListener('scroll', read);
    };
  }, [page]);
}
