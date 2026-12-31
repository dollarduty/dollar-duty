// The listeners the Budget screen attaches to its scroller, each in a hook that removes everything it added when
// its inputs change or the screen goes away.
import { type RefObject, useEffect, useRef } from 'react';
import { pullToRefresh, swipePages } from '../../kit';
import { addMonths } from '../../../engine/budget/model';

/**
 * Swipe sideways on the Budget list to page through months, anywhere but on a category row. Not while the number pad is up, so an amount being
 * typed can't land in another month.
 */
export function useMonthSwipe(
  scrollerRef: RefObject<HTMLElement | null>,
  ready: boolean,
  shown: { month: string | undefined; months: { month: string }[] },
  setMonth: (month: string) => void,
) {
  const latest = useRef({ shown, setMonth });
  latest.current = { shown, setMonth };
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const target = (dir: 1 | -1) => {
      const { month, months } = latest.current.shown;
      const next = month && addMonths(month, dir);
      return next && months.some((m) => m.month === next) ? next : null;
    };
    return swipePages(
      scroller,
      () => scroller.querySelector<HTMLElement>('.budget-pager'),
      (dir) => !scroller.querySelector('.pad-spacer') && target(dir) !== null,
      async (dir) => {
        const next = target(dir);
        if (!next) return;
        latest.current.setMonth(next);
        // React draws the new state a little later (a microtask or a task): wait for the pager to show the new month before the
        // transform that hides the swap is cleared.
        for (let i = 0; i < 20 && scroller.querySelector('.budget-pager')?.getAttribute('data-month') !== next; i++) {
          await (i < 5 ? Promise.resolve() : new Promise((r) => requestAnimationFrame(r)));
        }
      },
      // A category row drags sideways to show its own action, so it does not page the months.
      (target) => target instanceof Element && target.closest('.cat-swipe') !== null,
    );
  }, [ready]);
}

/** The space held open under Available to Budget while a refresh runs, the spinner in the middle of it. */
const REFRESH_GAP = 48;
/** The spinner's size, and the room pullToRefresh puts above it. */
const SPINNER = 28;
const SPINNER_TOP = 10;
/** Frames the list keeps still, no finger on it, before the original takes the bar back. */
const SETTLE = 4;

/** `el`'s box at rest. Flung back to the top, the search is still shrunk by the last frame of its scroll-away animation. */
function restingBox(el: HTMLElement) {
  const shrinks = el.classList.contains('budget-search');
  if (shrinks) el.style.setProperty('transform', 'none', 'important');
  const box = el.getBoundingClientRect();
  if (shrinks) el.style.removeProperty('transform');
  return box;
}

/**
 * Pulling the list down past its top refreshes. The month's Available to Budget, and the search and any note above it,
 * hold still while the list under them is pulled, so the space opens below Available to Budget, and the spinner sits in
 * that space; it stays open (`.refreshing`) until the refresh is done.
 */
export function usePullToRefresh(
  scrollerRef: RefObject<HTMLElement | null>,
  ready: boolean,
  refresh: () => Promise<unknown>,
) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // The month on show's: the pager keeps the months either side of it off the screen.
    const atb = () =>
      Array.from(scroller.querySelectorAll<HTMLElement>('.budget .atb')).find(
        (el) => Math.abs(el.getBoundingClientRect().left - scroller.getBoundingClientRect().left) < el.offsetWidth / 2,
      );
    let pulled = 0;
    // What a pull must not move: everything above the list's rows, the search and any note as well as Available to Budget.
    const heads = () => {
      const list = pager();
      const above = Array.from(scroller.children).filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          !el.classList.contains('budget-search-exit') &&
          !!list &&
          !!(el.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      );
      const pill = atb();
      return pill ? [...above, pill] : [];
    };
    // iOS clips the list's content above its own top, so these can't be held still by moving them against the pull: fixed
    // stand-ins stand where they rest and the originals, pulled down, are hidden. iOS moves the list before any scroll
    // event reaches us, so a stand-in put up once the pull has begun is late by a frame or more and is seen to jump. So
    // they go up as soon as a finger lands on the list at its top, and are already in place when the pull begins. Only at
    // the top: scrolled from there, the originals move (the search fades away at the bar and Available to Budget rises
    // to it), and a fixed stand-in would stay behind over the rows.
    let held: { el: HTMLElement; copy: HTMLElement; watch: MutationObserver }[] = [];
    let frame = 0;
    let touching = false;
    let pressed = false;
    let sideways = false;
    // The finger has moved up from the top: the list is about to scroll, not to be pulled.
    let leaving = false;
    let touchAt: { x: number; y: number; top: number } | undefined;
    let still = 0;
    let lastTop = scroller.scrollTop;
    const pager = () => scroller.querySelector<HTMLElement>('.budget-pager');
    // A month turning moves the original sideways, which a fixed stand-in can't follow.
    const turning = () => {
      const el = pager();
      return sideways || (!!el && (el.style.transform !== '' || el.getAnimations().length > 0));
    };
    const copyOf = (el: HTMLElement, at: { top: number; left: number; width: number; height: number }) => {
      // A <div>, not a clone of the <button>: iOS reads a button appearing during a tap as a hover menu the tap opened
      // and sends the tap no click, so a tap anywhere on the list near its top (a group header, a row) would be lost.
      const copy = document.createElement('div');
      copy.className = el.className;
      copy.innerHTML = el.innerHTML;
      // The same goes for the controls inside a note or the search.
      for (const control of copy.querySelectorAll('button, input')) {
        const text = document.createElement('span');
        text.className = control.className;
        if (control instanceof HTMLInputElement) {
          text.classList.add('ios-search-text');
          const field = el.querySelector('input');
          const typed = field?.value ?? '';
          // The browser's own padding on a field, so the words don't shift as the stand-in takes over.
          if (field) text.style.padding = getComputedStyle(field).padding;
          text.classList.toggle('typed', typed !== '');
          text.textContent = typed || control.placeholder;
        } else text.innerHTML = control.innerHTML;
        control.replaceWith(text);
      }
      copy.classList.add('pull-stand-in');
      copy.classList.toggle('pressed', pressed && el.classList.contains('atb'));
      copy.setAttribute('aria-hidden', 'true');
      Object.assign(copy.style, {
        top: `${at.top}px`,
        left: `${at.left}px`,
        width: `${at.width}px`,
        height: `${at.height}px`,
      });
      return copy;
    };
    const hold = () => {
      held = heads().map((el) => {
        const r = restingBox(el);
        // Held only at the top or pulled past it, so where it rests is where it is, less the pull.
        const at = { top: r.top - pulled, left: r.left, width: r.width, height: r.height };
        const copy = copyOf(el, at);
        // Kept the same as the original while it stands in for it: a refresh can change the amount under a held pull.
        const watch = new MutationObserver(() => {
          const fresh = copyOf(el, at);
          one.copy.replaceWith(fresh);
          one.copy = fresh;
        });
        const one = { el, copy, watch };
        return one;
      });
      for (const { el, copy, watch } of held) {
        scroller.after(copy);
        // Important, so it also wins over the search's scroll-away animation (budget-tab.css).
        el.style.setProperty('opacity', '0', 'important');
        watch.observe(el, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['class'],
        });
      }
    };
    const release = () => {
      for (const { el, copy, watch } of held) {
        watch.disconnect();
        copy.remove();
        el.style.removeProperty('opacity');
      }
      held = [];
    };
    const heldPill = () => held.find(({ el }) => el.classList.contains('atb'));
    const press = (on: boolean) => {
      pressed = on;
      heldPill()?.copy.classList.toggle('pressed', on);
    };
    const wanted = () =>
      !turning() && (scroller.scrollTop < 0 || (scroller.scrollTop === 0 && !leaving && (touching || still < SETTLE)));
    const follow = () => {
      const top = scroller.scrollTop;
      pulled = Math.max(0, -top);
      still = top === lastTop ? still + 1 : 0;
      lastTop = top;
      // The list moving takes the press off, as iOS takes :active off a button scrolled from under the finger.
      if (pressed && touchAt && Math.abs(top - touchAt.top) > 0.5) press(false);
      if (wanted()) {
        if (!held.length) hold();
      } else release();
    };
    // Followed every frame while held: iOS may let the bounce back settle without a last scroll event, and a settle
    // anywhere hands the bar back to the original.
    const track = () => {
      follow();
      frame = held.length || pulled ? requestAnimationFrame(track) : 0;
    };
    const wake = () => {
      still = 0;
      follow();
      if ((held.length || pulled) && !frame) frame = requestAnimationFrame(track);
    };
    const onTouchStart = (e: TouchEvent) => {
      touching = true;
      sideways = false;
      leaving = false;
      touchAt = { x: e.touches[0].clientX, y: e.touches[0].clientY, top: scroller.scrollTop };
      wake();
      press(e.target instanceof Node && !!heldPill()?.el.contains(e.target));
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!touchAt || sideways) return;
      const x = e.touches[0].clientX - touchAt.x;
      const y = e.touches[0].clientY - touchAt.y;
      // iOS sends the first moves before it scrolls the list, so the originals are back by the time they have to move.
      if (y < 0 && !leaving && scroller.scrollTop >= 0) {
        leaving = true;
        release();
      }
      // Read as swipePages reads it, in the same event, so the original is back the frame the pager moves it.
      if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
      // The touch is now a pull or a swipe, not a press.
      press(false);
      if (Math.abs(x) > Math.abs(y) * 1.2) {
        sideways = true;
        release();
      }
      touchAt = undefined;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length) return;
      touching = false;
      touchAt = undefined;
      press(false);
      wake();
    };
    // Before pullToRefresh's own listener, so the spinner is placed for this scroll's pull, not the last one's.
    scroller.addEventListener('scroll', wake, { capture: true, passive: true });
    scroller.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
    scroller.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    scroller.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true });
    const top = () => {
      const under = (heldPill()?.copy ?? atb())?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top;
      const gap = Math.max(pulled, scroller.classList.contains('refreshing') ? REFRESH_GAP : 0);
      return under + Math.max(0, (gap - SPINNER) / 2 - SPINNER_TOP);
    };
    const stop = pullToRefresh(
      scroller,
      top,
      async () => {
        scroller.classList.add('refreshing');
        try {
          await latest.current();
        } finally {
          scroller.classList.remove('refreshing');
        }
      },
      '.tab-scroller',
    );
    return () => {
      stop();
      cancelAnimationFrame(frame);
      release();
      scroller.removeEventListener('scroll', wake, { capture: true });
      scroller.removeEventListener('touchstart', onTouchStart, { capture: true });
      scroller.removeEventListener('touchmove', onTouchMove, { capture: true });
      scroller.removeEventListener('touchend', onTouchEnd, { capture: true });
      scroller.removeEventListener('touchcancel', onTouchEnd, { capture: true });
    };
  }, [ready]);
}
