// How far to scroll the budget list so a row tapped for the number pad shows, as iOS scrolls for its keyboard and as
// YNAB's Plan does: only as far as needed, so a row already in view stays put and one under the pad rises to sit on it,
// flush, with the rows over it still in sight. Flush, so no sliver of the row after it shows between the two.

/** The gap kept between the row and the bars above. */
const GAP = 8;

/** Pixels to scroll down (positive) or up (negative) so `row` (its top and bottom) lies between `top` and `bottom`. */
export function revealBy(row: { top: number; bottom: number }, top: number, bottom: number): number {
  if (row.bottom > bottom) return Math.min(row.bottom - bottom, row.top - top - GAP);
  if (row.top < top + GAP) return row.top - top - GAP;
  return 0;
}

/**
 * Where the space for the row starts: below the bars, and below where the row's group header pins (`pinsAt`, its sticky
 * top on screen) rather than where it is now. A header still lower down will pin as the list scrolls, so measuring it
 * where it is would stop the scroll short and leave the row under the pad.
 */
export function clearBelow(bars: number[], header?: { height: number; pinsAt: number }): number {
  return Math.max(0, ...bars, header ? header.pinsAt + header.height : 0);
}

/** Scrolls only as far as a row needs to show above the number pad and below the bars and its group's pinned header, smoothly, while the pad slides up. */
export function revealRow(row: HTMLElement, pad: HTMLElement | null) {
  const scroller = row.closest('.tab-scroller') ?? document.scrollingElement ?? document.documentElement;
  const bars = [document.querySelector('.appbar'), document.querySelector('.budget > .atb')].map(
    (el) => el?.getBoundingClientRect().bottom ?? 0,
  );
  // The group's header pins as the list scrolls: where it pins, not where it is now, is what the row must clear.
  const header = row.closest('section')?.querySelector<HTMLElement>('.cat-group');
  const top = clearBelow(
    bars,
    header && scroller instanceof HTMLElement
      ? {
          height: header.offsetHeight,
          pinsAt: scroller.getBoundingClientRect().top + (parseFloat(getComputedStyle(header).top) || 0),
        }
      : undefined,
  );
  const bottom = window.innerHeight - (pad?.offsetHeight ?? 0);
  const by = revealBy(row.getBoundingClientRect(), top, bottom);
  if (Math.abs(by) > 4) scroller.scrollBy({ top: by, behavior: 'smooth' });
}
