// The touches a story's play() makes: a finger's drag as pointer events, and iOS's rubber-band overscroll, which no
// desktop browser can make. Each one sends the events the app's own handlers listen for (kit/sheet-drag.ts,
// kit/pull-refresh.ts, kit/swipe-pages.ts), in the order a phone sends them. Only stories import this
// (test/architecture.test.ts).
import { userEvent, waitFor, within } from 'storybook/test';

// The mouse's pointer (id 1) is the one Chromium holds active, so setPointerCapture accepts it.
const pointer = (type: string, x: number, y: number, at: number) =>
  new PointerEvent(type, {
    bubbles: true,
    composed: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
    timeStamp: at,
  } as PointerEventInit);

/**
 * Drags a finger on `el` from (x, y) by (dx, dy) in `steps` moves over `ms`, then lifts it. Slow by default, so the
 * release is judged by distance and not as a flick (sheet-drag.ts reads the speed over the last 80 ms, and these moves
 * are further apart than that, so the release reads as still).
 */
export async function drag(
  el: Element,
  {
    x,
    y,
    dx = 0,
    dy = 0,
    steps = 10,
    ms = 1000,
  }: { x: number; y: number; dx?: number; dy?: number; steps?: number; ms?: number },
) {
  el.dispatchEvent(pointer('pointerdown', x, y, 0));
  for (let i = 1; i <= steps; i++) {
    await new Promise((r) => setTimeout(r, ms / steps));
    el.dispatchEvent(pointer('pointermove', x + (dx * i) / steps, y + (dy * i) / steps, 0));
  }
  el.dispatchEvent(pointer('pointerup', x + dx, y + dy, 0));
}

/** The top centre of `el`'s box, `inset` px down: where a finger takes a sheet by its grabber. */
export function topOf(el: Element, inset = 12) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + inset };
}

/**
 * Pulls `scroller` down past its top by `px` and lets go, as iOS's rubber band does: while the finger is down scrollTop
 * reads below zero and the scroller reports a scroll; then the finger lifts. Chromium cannot scroll above zero, so the
 * reading is put on the element for the length of the pull.
 */
export async function overscroll(scroller: Element, px: number) {
  const r = scroller.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + 40;
  scroller.dispatchEvent(touch('touchstart', scroller, x, y));
  scroller.dispatchEvent(touch('touchmove', scroller, x, y + px));
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => -px });
  scroller.dispatchEvent(new Event('scroll', { bubbles: false }));
  scroller.dispatchEvent(touch('touchend', scroller, x, y + px));
  delete (scroller as unknown as Record<string, unknown>).scrollTop;
  await new Promise((r) => setTimeout(r));
}

/** Waits until React has run the effects of the first render, where the app attaches most of its listeners. */
export const settled = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)));

const touch = (type: string, target: Element, x: number, y: number) => {
  const t = new Touch({ identifier: 1, target, clientX: x, clientY: y });
  return new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    touches: type === 'touchend' ? [] : [t],
    changedTouches: [t],
    targetTouches: type === 'touchend' ? [] : [t],
  });
};

/** A finger's swipe across `el` by `dx`, from its middle, as touch events (kit/swipe-pages.ts listens for these). */
export async function swipe(el: Element, dx: number, { steps = 10, ms = 300 } = {}) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + Math.min(r.height / 2, 200);
  el.dispatchEvent(touch('touchstart', el, x, y));
  for (let i = 1; i <= steps; i++) {
    await new Promise((res) => setTimeout(res, ms / steps));
    el.dispatchEvent(touch('touchmove', el, x + (dx * i) / steps, y));
  }
  el.dispatchEvent(touch('touchend', el, x + dx, y));
}

/** Scrolls `root`'s list to its end a page at a time, as a person reading down it does, until the list says it ends. */
export async function readToEnd(root: Element, end: string, { timeout = 10_000 } = {}) {
  const until = Date.now() + timeout;
  for (;;) {
    const last = root.querySelector('.list-end');
    if (last?.textContent === end) return last as HTMLElement;
    if (Date.now() > until) throw new Error(`the list never said "${end}"`);
    root.querySelector('.more-pages')?.scrollIntoView();
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Taps a tab in the tab bar and waits until it has slid in (shell/tab-slide.ts): until then the tab before is still on the
 * page, so a story that read straight away could read the wrong tab.
 */
export async function openTab(root: HTMLElement, name: RegExp) {
  await userEvent.click(await within(root).findByRole('button', { name }));
  await waitFor(() => {
    if (root.querySelector('.tab-page[inert]')) throw new Error('the tab is still sliding');
  });
}
