import { animateSpring, finished, springDuration } from '../kit/motion';
import { screenMoves } from '../kit/screen-still';

/**
 * Switching tabs is a pager, as Material's tabs are: they sit side by side in the tab bar's order, and the whole screen
 * slides toward the one chosen, the next following edge to edge. The live pages move under the live dock. A view transition
 * would show pictures of both instead, which turned the dock's glass see-through and held taps until the slide ended.
 */

/**
 * Which way the screen moves from one tab to another, in the tab bar's order: 1 when the tab chosen sits after the one
 * on show, -1 before it, 0 for the same tab. Right to left, the bar runs the other way, and so does the motion.
 */
export function tabStep<T>(order: readonly T[], from: T, to: T, rtl: boolean): -1 | 0 | 1 {
  const step = Math.sign(order.indexOf(to) - order.indexOf(from)) as -1 | 0 | 1;
  return step === 0 ? 0 : rtl ? (-step as -1 | 1) : step;
}

/** Whether a tab can slide here: not with reduced motion, nor where the browser cannot animate. */
export const canSlide = () => typeof Element.prototype.animate === 'function' && springDuration() > 1;

const sliding = new WeakMap<Element, Animation>();
/** Where a page is now, in px, mid-slide or at rest. */
const at = (page: Element) => parseFloat(getComputedStyle(page).translate) || 0;

/**
 * Slides `from` out and `to` in, `step` pages along. A tap mid-slide goes on from where the pages are, so nothing jumps.
 * `done` takes `from` out of the page, once the slide has ended; the function returned stops that, for a newer slide.
 */
export function slideTabs(from: HTMLElement, to: HTMLElement, step: -1 | 1, done: () => void): () => void {
  const width = window.innerWidth;
  const start = at(from);
  const pages: [HTMLElement, number, number][] = [
    [from, start, -step * width],
    [to, start + step * width, 0],
  ];
  const running = pages.map(([page, x, end]) => {
    sliding.get(page)?.cancel();
    page.classList.add('sliding');
    const animation = animateSpring(page, [{ translate: `${x}px 0` }, { translate: `${end}px 0` }]);
    sliding.set(page, animation);
    return animation;
  });
  let live = true;
  // The page chosen comes to rest. The one that left stays off the screen until `done` takes it out of the page: put back
  // first, it would show over the chosen one for a frame.
  const rest = () => {
    if (sliding.get(to) !== running[1]) return;
    running[1].cancel();
    sliding.delete(to);
    to.classList.remove('sliding');
  };
  const ended = Promise.all(running.map(finished));
  screenMoves(ended);
  void ended.then(() => {
    if (!live) return;
    rest();
    done();
  });
  return () => {
    live = false;
  };
}
