// A finger's drag for rows the desktop reorders on the browser's own drag and drop (the budget's categories, the
// sidebar's accounts). A finger (a tablet, or a browser's responsive mode) gets no drag and drop from the browser: its
// drag scrolls whatever is under it. So a finger held still on a row lifts it, as the phone's lists do
// (ui/kit/reorder.ts), and its drag then moves the row and not the page; one that moves at once is a scroll, as before.
// Held and let go where it is, it opens the menu a right-click opens, the long press the browser would have made.
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';

/** How long a finger holds still before the row lifts, and how far it may stray meanwhile: ui/kit/reorder.ts's. */
const HOLD_MS = 450;
const SLOP_PX = 8;
/** Held this close to a scroll area's top or bottom edge, a lifted row scrolls it, up to this far a frame: the phone's Edit list's (ui/tabs/budget/edit-list.tsx). */
const EDGE = 72;
const MAX_STEP = 16;

/** The nearest area around `el` that scrolls up and down. */
function scrollerOf(el: Element): HTMLElement | null {
  for (let s = el.parentElement; s; s = s.parentElement) {
    if (s.scrollHeight > s.clientHeight && /auto|scroll/.test(getComputedStyle(s).overflowY)) return s;
  }
  return null;
}

/** How far to scroll `s` this frame for a finger at `y`: toward the edge it is near, faster the nearer. Its top edge is below what is pinned there (its scroll-padding-top, the budget's month heads). */
function edgeStep(s: HTMLElement, y: number): number {
  const box = s.getBoundingClientRect();
  const top = box.top + (Number.parseFloat(getComputedStyle(s).scrollPaddingTop) || 0);
  const bottom = box.top + s.clientHeight;
  const dir = y < top + EDGE ? -(top + EDGE - y) / EDGE : y > bottom - EDGE ? (y - (bottom - EDGE)) / EDGE : 0;
  return Math.round(Math.min(1, Math.abs(dir)) * MAX_STEP * Math.sign(dir));
}

/** What a row does as a lifted row passes over it, leaves it, and is let go on it. */
export type FingerTarget = {
  hover: (y: number, box: DOMRect) => void;
  leave: () => void;
  land: (y: number, box: DOMRect) => void;
};

/** The rows a finger's drag can drop on, by their data-drop-key. */
const targets = new Map<string, FingerTarget>();

/** Makes the element given `{ 'data-drop-key': key }` a place a finger's drag can drop, with the latest handlers. */
export function useFingerTarget(key: string, target: FingerTarget) {
  const latest = useRef(target);
  latest.current = target;
  useEffect(() => {
    const t: FingerTarget = {
      hover: (y, box) => latest.current.hover(y, box),
      leave: () => latest.current.leave(),
      land: (y, box) => latest.current.land(y, box),
    };
    targets.set(key, t);
    return () => {
      if (targets.get(key) === t) targets.delete(key);
    };
  }, [key]);
  return { 'data-drop-key': key };
}

/**
 * On a row's pointerdown: a finger's hold-then-drag. `lift` runs when the row lifts (what is dragged is set), `end`
 * when the finger lets go or the drag is cancelled, after any drop.
 */
export function fingerDrag(e: ReactPointerEvent<HTMLElement>, lift: () => void, end: () => void) {
  if (e.pointerType === 'mouse' || !e.isPrimary || e.button !== 0) return;
  const el = e.currentTarget;
  // A control in the row is its own; the row itself may be a link (the sidebar's accounts).
  const control = (e.target as Element).closest('button,input,label,a,[role="menu"],[role="dialog"]');
  if (control && control !== el) return;
  const row = el.closest('tr') ?? el;
  const id = e.pointerId;
  const [x0, y0] = [e.clientX, e.clientY];
  let lifted = false;
  let moved = false;
  let over: { key: string; el: Element } | null = null;
  let finger = { x: x0, y: y0 };
  let frame = 0;
  const scroller = scrollerOf(el);

  /** Each frame while lifted: near an edge, scroll, and show where the row would go under the finger now. */
  const edgeScroll = () => {
    const step = scroller ? edgeStep(scroller, finger.y) : 0;
    if (scroller && step) {
      const was = scroller.scrollTop;
      scroller.scrollTop += step;
      if (scroller.scrollTop !== was) {
        const at = hit(finger.x, finger.y);
        if (at) targets.get(at.key)?.hover(finger.y, at.el.getBoundingClientRect());
      }
    }
    frame = requestAnimationFrame(edgeScroll);
  };

  const timer = window.setTimeout(() => {
    lifted = true;
    lift();
    row.setAttribute('data-lifted', '');
    try {
      el.setPointerCapture(id);
    } catch {
      // The pointer is gone already; its up or cancel ends this.
    }
    navigator.vibrate?.(10);
    frame = requestAnimationFrame(edgeScroll);
  }, HOLD_MS);

  const hit = (x: number, y: number) => {
    const found = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-key]');
    const key = found?.dataset.dropKey;
    if (over && over.key !== key) targets.get(over.key)?.leave();
    over = found && key ? { key, el: found } : null;
    return over;
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (!lifted) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > SLOP_PX) finish();
      return;
    }
    moved = true;
    finger = { x: ev.clientX, y: ev.clientY };
    const at = hit(ev.clientX, ev.clientY);
    if (at) targets.get(at.key)?.hover(ev.clientY, at.el.getBoundingClientRect());
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    const at = lifted && moved ? hit(ev.clientX, ev.clientY) : null;
    if (at) targets.get(at.key)?.land(ev.clientY, at.el.getBoundingClientRect());
    const held = lifted && !moved;
    finish();
    // Held and let go in place: the long press's menu, which the hold kept the browser from opening. Before the swallow
    // below, which would eat the click that opens it.
    if (held)
      el.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ev.clientX, clientY: ev.clientY }),
      );
    // The lifted row was dragged or held, not tapped.
    if (lifted) swallowClick();
  };
  const cancel = (ev: PointerEvent) => {
    if (ev.pointerId === id) finish();
  };
  // Once lifted the finger drags the row, not what scrolls under it.
  const touchmove = (ev: TouchEvent) => {
    if (lifted && ev.cancelable) ev.preventDefault();
  };
  // The browser's long press would open the menu, or start its own drag, while the finger is down.
  const block = (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  function finish() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (over) targets.get(over.key)?.leave();
    over = null;
    if (lifted) end();
    row.removeAttribute('data-lifted');
    removeEventListener('pointermove', move, true);
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', cancel, true);
    removeEventListener('touchmove', touchmove, true);
    removeEventListener('contextmenu', block, true);
    removeEventListener('dragstart', block, true);
  }
  addEventListener('pointermove', move, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', cancel, true);
  addEventListener('touchmove', touchmove, { capture: true, passive: false });
  addEventListener('contextmenu', block, true);
  addEventListener('dragstart', block, true);
}

function swallowClick() {
  const swallow = (c: Event) => {
    c.stopPropagation();
    c.preventDefault();
  };
  addEventListener('click', swallow, { capture: true, once: true });
  // A lift that fires no click must not eat the next real tap.
  setTimeout(() => removeEventListener('click', swallow, { capture: true }), 400);
}
