// Brings an element into view sideways only, in each scroll area around it that scrolls sideways. scrollIntoView has no
// "leave the block axis alone": block 'nearest' on an element in a pinned header, inside a scroller whose
// scroll-padding-block-start is that header's height (budget.css .dd-budget-page), finds it "under" the padding and
// scrolls up by the header's height on every call (without this, each month paged moved the budget table up 106px).

/** How far to scroll a view [start, end) so [from, to) is in it, as scrollIntoView's 'nearest' does: 0 when it is already in, or wider than the view and covering it. */
export function nearestDelta(from: number, to: number, start: number, end: number): number {
  const wider = to - from > end - start;
  if (from < start && to <= end) return wider ? to - end : from - start;
  if (to > end && from >= start) return wider ? from - start : to - end;
  return 0;
}

const px = (value: string) => Number.parseFloat(value) || 0;

/** Scrolls every sideways scroll area around `el` the least that shows it, past each one's scroll-padding-inline. */
export function revealSideways(el: HTMLElement, behavior: ScrollBehavior = 'auto'): void {
  let { left, right } = el.getBoundingClientRect();
  for (let s = el.parentElement; s; s = s.parentElement) {
    const style = getComputedStyle(s);
    const room = s.scrollWidth - s.clientWidth;
    if (room <= 0 || !/auto|scroll/.test(style.overflowX)) continue;
    const rtl = style.direction === 'rtl';
    const lead = px(style.scrollPaddingInlineStart);
    const trail = px(style.scrollPaddingInlineEnd);
    const edge = s.getBoundingClientRect().left + s.clientLeft;
    const start = edge + (rtl ? trail : lead);
    const end = edge + s.clientWidth - (rtl ? lead : trail);
    // Within what the area can scroll: scrollLeft runs 0..room, or -room..0 right to left.
    const [least, most] = rtl ? [-room - s.scrollLeft, -s.scrollLeft] : [-s.scrollLeft, room - s.scrollLeft];
    const delta = Math.min(most, Math.max(least, nearestDelta(left, right, start, end)));
    if (!delta) continue;
    s.scrollBy({ left: delta, behavior });
    left -= delta;
    right -= delta;
  }
}
