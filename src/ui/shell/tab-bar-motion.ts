/** Scrolling up faster than this, in px per second, brings the tab bar back; slower keeps it tucked away. */
export const SHOW_SPEED = 750;

/** Scroll samples further apart than this are a new gesture: a pause before a flick is not part of the flick's speed. */
const GESTURE_GAP = 100;

/** Where the last scroll sample left off: whether the bar is away, the scroll position, its time (ms) and its scroller. */
export interface BarMotion {
  away: boolean;
  top: number;
  at: number | null;
  from: unknown;
}

/** The event a panel sends when it goes and the bar should come back; it lives in the kit so tabs can send it. */
export { BAR_BACK } from '../kit/bar-back';

/** The bar is back when the screen first shows, and when a tab is chosen. */
export const startBarMotion: BarMotion = { away: false, top: 0, at: null, from: null };

/**
 * The bar after a scroll sample: `top` px from the top of `from` (the scroller), at `at` ms. Scrolling down tucks the bar
 * away; scrolling up brings it back only fast; at the top it is always back. A sample that cannot be judged (the first on a
 * scroller, or no time since the last) only moves the baseline.
 */
export function scrollMotion(m: BarMotion, from: unknown, top: number, at: number): BarMotion {
  if (top <= 0) return { away: false, top, at, from };
  if (from !== m.from || m.at === null || at <= m.at) return { ...m, top, at, from };
  const moved = top - m.top;
  if (moved > 0) return { away: true, top, at, from };
  const fast = (-moved * 1000) / (at - m.at) > SHOW_SPEED;
  if (moved < 0 && fast && at - m.at <= GESTURE_GAP) return { away: false, top, at, from };
  return { ...m, top, at, from };
}

/**
 * Whether a scroller has anything to scroll to. Its bottom padding keeps room for the bar, so it does not count: a list
 * that fits on screen with that padding still has nothing to scroll to.
 */
export function hasRoomToScroll(scrollHeight: number, clientHeight: number, paddingBottom: number): boolean {
  return scrollHeight - clientHeight - paddingBottom > 1;
}

/**
 * Whether a scroller is scrolled as far down as it goes, or past it as iOS bounces. A pixel short still counts: scroll
 * positions can be fractional. A scroller with nothing to scroll to is at its top, not its bottom.
 */
export function atBottom(top: number, scrollHeight: number, clientHeight: number): boolean {
  return top > 0 && top >= scrollHeight - clientHeight - 1;
}

/** The bar at rest: back when there is nothing to scroll to, at the top, or at the bottom; otherwise as it was. */
export function barAtRest(m: BarMotion, top: number, room: boolean, bottom: boolean): BarMotion {
  return top <= 0 || !room || bottom ? { ...m, away: false } : m;
}
