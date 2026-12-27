// The end of a register read a page at a time, as YNAB 4 and YNAB web show an account in one scroller: the next page
// is read while the end is still a screen and a half below the view, so scrolling never meets it. The button stays,
// for the keyboard and for a browser with no IntersectionObserver.
import { type ReactNode, useEffect, useRef } from 'react';
import { Button } from '../kit';

/** How far below the view, in views, the next page is read. */
export const AHEAD = 1.5;

/** Whether an end whose top is at `endTop` is within reach of a view ending at `viewBottom`, `viewHeight` tall. */
export function withinReach(endTop: number, viewBottom: number, viewHeight: number, ahead = AHEAD): boolean {
  return endTop < viewBottom + ahead * viewHeight;
}

/** The scroller the end sits in: the nearest ancestor that scrolls up and down, or the window. */
function scrollerOf(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

/**
 * Asks for more (`onMore`) as the end comes within reach, and again after each page (`shown` rows) until the end is
 * that far off again. Measured after each page; an end out of reach is then watched by a new observer, whose report asks
 * without measuring again: rows drawn since may have moved the end, and it does not report twice while the end stays near.
 */
export function ReadAhead({
  more,
  onMore,
  shown,
  children,
}: {
  more: boolean;
  onMore: () => void;
  shown: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ask = useRef(onMore);
  ask.current = onMore;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each page shown measures again
  useEffect(() => {
    const el = ref.current;
    if (!el || !more) return;
    const root = scrollerOf(el);
    const bottom = root ? root.getBoundingClientRect().bottom : innerHeight;
    const height = root ? root.clientHeight : innerHeight;
    if (withinReach(el.getBoundingClientRect().top, bottom, height)) return ask.current();
    if (typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && ask.current(), {
      root,
      rootMargin: `0px 0px ${AHEAD * 100}% 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [more, shown]);
  if (!more) return null;
  return (
    <div ref={ref} style={{ display: 'flex', justifyContent: 'center' }}>
      <Button variant="bare" style={{ margin: 10 }} onPress={onMore}>
        {children}
      </Button>
    </div>
  );
}
