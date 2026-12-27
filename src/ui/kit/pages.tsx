// A list read a page at a time as it scrolls, as a register's older transactions are: the next page is read while the
// end of the list is still a screen and a half away, so scrolling never meets it. The pages are read again whenever the
// list they extend changes, so a row edited or synced since shows as it is now.
import { useEffect, useMemo, useRef, useState } from 'react';

/** Rows each page adds. */
const PAGE = 60;
/** How far past the bottom of the screen, in screens, the next page is read. */
const AHEAD = 1.5;

/** The first `count` rows past what the list shows, and whether there are more past those. */
export type ReadPages<T> = (count: number) => { rows: T[]; more: boolean };

/**
 * The rows `read` has given so far, whether there are more (`more` until the first page is read: what the list itself
 * says), and the call that reads the next page. `faster` reads as many again as are read already, for when the last
 * page added nothing to show (a filter hides it), so a long walk to the next row shown takes a few reads, not hundreds.
 * Read again when `list` changes; back to `start` rows when `key` does.
 */
export function usePages<T>(
  read: ReadPages<T>,
  key: string,
  list: unknown,
  more: boolean,
  start = 0,
): { rows: T[]; more: boolean; count: number; showMore: (faster?: boolean) => void } {
  const [count, setCount] = useState(start);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else setCount(0);
  }, [key]);
  // `read` is made anew on each render: `list` and `key` say when it reads something else.
  const page = useMemo(() => (count ? read(count) : null), [key, count, list]);
  return {
    rows: page?.rows ?? [],
    more: page ? page.more : more,
    count,
    showMore: (faster = false) => setCount((n) => n + (faster ? Math.max(PAGE, n) : PAGE)),
  };
}

/**
 * The end of a list read a page at a time. While there is `more`, it asks for it (`onMore`) as it comes within a
 * screen and a half of view, and again after each page until the end is that far off; a spinner fades in only if
 * the end is in view and the page has not come within a moment. With no more, it says `end`, if anything.
 */
export function MorePages({
  more,
  onMore,
  shown,
  end,
  label = 'Loading more',
}: {
  more: boolean;
  onMore: () => void;
  shown: number;
  end?: string;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ask = useRef(onMore);
  ask.current = onMore;
  // Measured after each page. An end out of reach is then watched by a new observer, which reports where it stands at the
  // next frame and each time it comes near, and that report is what asks. Measuring again on a report could lose it: the
  // days above, drawn since, may have moved the end, and the observer does not report again while it stays near.
  useEffect(() => {
    const el = ref.current;
    if (!el || !more) return;
    const root = el.closest('ios-page');
    const bottom = root ? root.getBoundingClientRect().bottom : innerHeight;
    const height = root ? root.clientHeight : innerHeight;
    if (el.getBoundingClientRect().top < bottom + AHEAD * height) return ask.current();
    const io = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && ask.current(), {
      root,
      rootMargin: `0px 0px ${AHEAD * 100}% 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [more, shown]);
  if (more)
    return (
      <div ref={ref} className="more-pages" role="progressbar" aria-label={label}>
        <svg className="ios-spinner" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
          {SPOKES}
        </svg>
      </div>
    );
  return end ? <p className="list-end">{end}</p> : null;
}

/** UIActivityIndicatorView (medium): eight spokes, stepping round, as the budget picker's spinner. */
const SPOKES = Array.from({ length: 8 }, (_, i) => (
  <rect
    key={i}
    x="9"
    y="1"
    width="2"
    height="5.5"
    rx="1"
    fill="currentColor"
    opacity={1 - i * 0.1}
    transform={`rotate(${-i * 45} 10 10)`}
  />
));
