import { useLayoutEffect, useRef } from 'react';

/** The window height under which the header rises by --dd-head-lift (budget.css's max-height query). */
const SHORT_WINDOW = '(max-height: 640px)';

/**
 * How far the sticky header may rise on a short window (budget.css, max-height): the cards scroll away and
 * the header stops with its column names, and Add group beside them, at the top. Kept as --dd-head-lift on the
 * <thead>, measured again whenever the header's height changes (the search's count showing).
 * And how tall the header is once pinned, as --dd-pinned on the page that scrolls, where the scrollbar's track starts
 * (budget.css), so the scrollbar runs beside the rows alone.
 */
export function useHeadLift() {
  const ref = useRef<HTMLTableSectionElement>(null);
  useLayoutEffect(() => {
    const head = ref.current;
    if (!head) return;
    const scroller = head.closest<HTMLElement>('.dd-budget-page');
    const short = matchMedia(SHORT_WINDOW);
    // Written only on a change: the shell watches the page's style for scrollbars (scrollbar-inset.ts).
    const set = (el: HTMLElement, name: string, value: string) => {
      if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
    };
    const read = () => {
      const box = head.getBoundingClientRect();
      // What stays: the column names' row, with Add group and Collapse all beside the names. The search and the filter sit
      // beside the cards and go with them; ⌘F and / bring the search back (BudgetPage's openSearch).
      const names = head.querySelector('.dd-head-names');
      const lift = Math.max(0, Math.floor(names ? names.getBoundingClientRect().top - box.top : 0));
      set(head, '--dd-head-lift', `${lift}px`);
      // On the page's pane, so the box over the scrollbar's strip (BudgetPage's .dd-scroll-plug) has them too. How much
      // header shows: all of it, less what a short window's header has risen by as the page scrolls.
      const pane = scroller?.parentElement;
      if (scroller && pane) {
        const risen = short.matches ? Math.min(lift, scroller.scrollTop) : 0;
        set(pane, '--dd-pinned', `${box.height - risen}px`);
        // The column names' row, whose lines the box carries on (budget.css).
        set(pane, '--dd-names', `${names ? names.getBoundingClientRect().height : 0}px`);
        // The box's width: from the table's edge to the page's, so its line sits on the track's at any zoom. The
        // scrollbar's measured width (--dd-own-scrollbar) is whole pixels, half a pixel out at 90% or 110%. A table
        // wider than the page, scrolled sideways, has no edge there; the measured width does then.
        const outer = scroller.getBoundingClientRect();
        const rtl = getComputedStyle(scroller).direction === 'rtl';
        const gutter = rtl ? box.left - outer.left : outer.right - box.right;
        if (gutter > 0 && gutter < 30) set(pane, '--dd-gutter', `${gutter}px`);
        else pane.style.removeProperty('--dd-gutter');
      }
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(head, { box: 'border-box' });
    short.addEventListener('change', read);
    // Only a short window's header moves as the page scrolls.
    const scrolled = () => {
      if (short.matches) read();
    };
    scroller?.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      observer.disconnect();
      short.removeEventListener('change', read);
      scroller?.removeEventListener('scroll', scrolled);
    };
  }, []);
  return ref;
}
