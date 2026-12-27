// Swiping sideways between pages of the same list, like paging days in Calendar. The pager holds the
// current page with its neighbours beside it, so the next page is already on screen under the finger
// and the strip follows the finger 1:1. Vertical scrolling stays native; a gesture is taken as a swipe
// only once it is clearly more sideways than up or down. On release the strip springs to the page it
// is closest to, or the one a flick points at. A touch during that spring takes the strip over where
// it is. At the first or last page it rubber-bands. Numbers measured on Calendar's Day view.
import { animateSpring, finished } from './motion';

/**
 * Releasing slower than this turns the page only past half of it. Calendar turns for a swipe that
 * averages 0.42 pt/ms and springs back at 0.33; the touch events of those swipes, read the way the
 * code below reads them (last 100 ms), give about 0.34 and 0.27, so 0.30 sits between.
 */
const FLICK_SPEED = 0.3; // points per millisecond
/** A page turn settles in about 300 ms, a little faster than the sheet's 500 ms spring. */
const TURN_MS = 400;

/** How far a stretched edge moves for a finger that has pulled `x` past it: UIScrollView's rubber band. */
export function rubberBand(x: number, width: number): number {
  return Math.sign(x) * (1 - 1 / ((Math.abs(x) * 0.55) / width + 1)) * width;
}

/**
 * `scroller` receives the touches and `strip()` is the element that moves: the current page with its
 * neighbours, which are placed one scroller-width either side of it. `canGo(dir)` says whether there is
 * a page that way (1 = next, from a swipe left; -1 = previous). `go(dir)` makes that page the current
 * one and resolves once the strip shows it laid out afresh (neighbours moved), so the transform can be
 * cleared in the same frame. A touch that begins where `skip(target)` says is left alone: something there
 * handles its own sideways drag. Returns a cleanup.
 */
export function swipePages(
  scroller: HTMLElement,
  strip: () => HTMLElement | null,
  canGo: (dir: 1 | -1) => boolean,
  go: (dir: 1 | -1) => Promise<void> | void,
  skip?: (target: EventTarget | null) => boolean,
) {
  let start: { x: number; y: number } | null = null;
  let base = 0; // where the strip was when this touch began (not 0 when it grabbed a spring in flight)
  let axis: 'x' | 'y' | null = null;
  let offset = 0;
  let samples: { t: number; x: number }[] = [];
  let running: Animation | null = null;
  let committing = false;

  const place = (el: HTMLElement, x: number) => (el.style.transform = x ? `translateX(${x}px)` : '');
  const currentX = (el: HTMLElement) => new DOMMatrix(getComputedStyle(el).transform).m41;

  const onStart = (e: TouchEvent) => {
    if (committing || e.touches.length !== 1) return;
    if (skip?.(e.target)) {
      start = null;
      return;
    }
    const el = strip();
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    axis = null;
    base = 0;
    offset = 0;
    samples = [];
    if (running && el) {
      // Catch the strip where it is: no jump, and the gesture is sideways from the first touch.
      base = offset = currentX(el);
      running.cancel();
      running = null;
      place(el, base);
      axis = 'x';
    }
  };

  const onMove = (e: TouchEvent) => {
    if (!start) return;
    const x = e.touches[0].clientX - start.x;
    const y = e.touches[0].clientY - start.y;
    if (!axis) {
      if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
      axis = Math.abs(x) > Math.abs(y) * 1.2 ? 'x' : 'y';
    }
    if (axis !== 'x') return;
    e.preventDefault();
    const el = strip();
    if (!el) return;
    const raw = base + x;
    // Past the first or last page the content resists, as a scroll view does at its ends.
    offset = canGo(raw < 0 ? 1 : -1) ? raw : rubberBand(raw, scroller.clientWidth);
    place(el, offset);
    samples.push({ t: e.timeStamp, x: e.touches[0].clientX });
    if (samples.length > 8) samples.shift();
  };

  const onEnd = async (e: TouchEvent) => {
    if (!start) return;
    start = null;
    if (axis !== 'x') return;
    const el = strip();
    if (!el) return;
    const w = scroller.clientWidth;
    const recent = samples.filter((p) => e.timeStamp - p.t < 100);
    const velocity =
      recent.length > 1
        ? (recent[recent.length - 1].x - recent[0].x) / Math.max(1, recent[recent.length - 1].t - recent[0].t)
        : 0;
    // A flick turns the page the way it points; otherwise whichever page is more than half in view.
    const dir: 1 | -1 | 0 =
      Math.abs(velocity) > FLICK_SPEED ? (velocity < 0 ? 1 : -1) : Math.abs(offset) > w / 2 ? (offset < 0 ? 1 : -1) : 0;
    if (dir && canGo(dir)) {
      const turn = animateSpring(
        el,
        [{ transform: `translateX(${offset}px)` }, { transform: `translateX(${-dir * w}px)` }],
        { duration: TURN_MS },
      );
      running = turn;
      await finished(turn);
      if (running !== turn) return; // grabbed meanwhile: the new touch owns the strip
      committing = true;
      await go(dir);
      // The new page is laid out where the strip's origin is, so showing it means clearing the shift.
      turn.cancel();
      place(el, 0);
      running = null;
      committing = false;
    } else {
      const back = animateSpring(el, [{ transform: `translateX(${offset}px)` }, { transform: 'none' }]);
      running = back;
      place(el, 0);
      await finished(back);
      if (running !== back) return;
      back.cancel();
      running = null;
    }
  };

  scroller.addEventListener('touchstart', onStart, { passive: true });
  scroller.addEventListener('touchmove', onMove, { passive: false });
  scroller.addEventListener('touchend', onEnd);
  scroller.addEventListener('touchcancel', onEnd);
  return () => {
    scroller.removeEventListener('touchstart', onStart);
    scroller.removeEventListener('touchmove', onMove);
    scroller.removeEventListener('touchend', onEnd);
    scroller.removeEventListener('touchcancel', onEnd);
  };
}
