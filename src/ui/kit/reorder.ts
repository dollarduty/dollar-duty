// Reordering a list's rows the way an iPhone list does without an Edit button: touch and hold a row until it lifts,
// drag it, and let go where it should go. The others slide aside as it passes. A finger that moves before the row
// lifts is a scroll, and nothing happens; once lifted, the page doesn't scroll and the row isn't tapped.
import { type RefObject, useRef } from 'react';
import { useBoundElement } from './bound-element';

const HOLD_MS = 450;
const SLOP_PX = 8;
/** With a hold menu on the rows, how far the finger drags after the hold before the row leaves the menu and moves. */
const DRAG_PX = 14;
/** Sent on a row as it starts to move, so a hold menu it opened stands down (hold-menu.tsx). */
export const REORDER_LIFT = 'reorder-lift';

/**
 * Makes the rows of `container` (its children) reorderable; returns what undoes it. With `handle`, a row lifts only
 * when held by an element matching it, so lists inside the rows can have reorderable rows of their own.
 *
 * With `withMenu`, the rows also open a menu on the same hold, as an iPhone's Home Screen icons do: the hold opens the
 * menu, and only a drag after it moves the row, closing the menu as it goes.
 */
export function reorderable(
  container: HTMLElement,
  onMove: (from: number, to: number) => void,
  onLift?: () => void,
  handle?: string,
  withMenu = false,
): () => void {
  let row: HTMLElement | null = null;
  let rows: HTMLElement[] = [];
  /** Each row's middle as it was lifted, so rows of any height (a whole group of rows, say) find their place. */
  let middles: number[] = [];
  let from = -1;
  let to = -1;
  let startY = 0;
  let startX = 0;
  let timer = 0;
  let lifted = false;
  /** Held long enough, with a menu: the next drag lifts the row. */
  let armed = false;
  let pointer = -1;

  const reset = () => {
    clearTimeout(timer);
    for (const r of rows) {
      r.style.transform = '';
      r.classList.remove('lifted', 'reordering');
    }
    container.classList.remove('reordering');
    row = null;
    rows = [];
    lifted = false;
    armed = false;
    pointer = -1;
  };
  const lift = () => {
    if (!row) return;
    lifted = true;
    rows = [...container.children] as HTMLElement[];
    middles = rows.map((r) => {
      const box = r.getBoundingClientRect();
      return box.top + box.height / 2;
    });
    row.classList.add('lifted');
    container.classList.add('reordering');
    for (const r of rows) if (r !== row) r.classList.add('reordering');
    try {
      row.setPointerCapture(pointer);
    } catch {
      // The pointer is gone already; the next move or up resets.
    }
    onLift?.();
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || row) return;
    let target = e.target as HTMLElement | null;
    if (handle && !target?.closest(handle)) return;
    while (target && target.parentElement !== container) target = target.parentElement;
    if (!target) return;
    row = target;
    from = to = [...container.children].indexOf(row);
    startX = e.clientX;
    startY = e.clientY;
    pointer = e.pointerId;
    timer = window.setTimeout(() => {
      if (!withMenu) return lift();
      armed = true;
    }, HOLD_MS);
  };
  const move = (e: PointerEvent) => {
    if (!row || e.pointerId !== pointer) return;
    const dy = e.clientY - startY;
    if (!lifted) {
      const far = Math.max(Math.abs(dy), Math.abs(e.clientX - startX));
      if (armed) {
        if (far <= DRAG_PX) return;
        // The menu goes and the row follows the finger from here; it moved DRAG_PX already, which the next move shows.
        row.dispatchEvent(new CustomEvent(REORDER_LIFT));
        lift();
      } else {
        if (far > SLOP_PX) reset();
        return;
      }
    }
    // The move is the row's: a sheet around the list doesn't take it as a pull down.
    e.preventDefault();
    const height = row.offsetHeight;
    // Its place is past every row whose middle its own middle has passed.
    const middle = middles[from] + dy;
    to = from;
    while (to < rows.length - 1 && middle >= middles[to + 1]) to++;
    while (to > 0 && middle <= middles[to - 1]) to--;
    row.style.transform = `translateY(${dy}px)`;
    rows.forEach((r, i) => {
      if (r === row) return;
      const shift = from < i && i <= to ? -height : to <= i && i < from ? height : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  };
  const up = (e: PointerEvent) => {
    if (!row || e.pointerId !== pointer) return;
    const moved = lifted;
    const [a, b] = [from, to];
    reset();
    if (!moved) return;
    // The row was dragged, not tapped.
    const swallow = (c: Event) => {
      c.stopPropagation();
      c.preventDefault();
    };
    container.addEventListener('click', swallow, { capture: true, once: true });
    // A drop off the row fires no click; the next real tap must still get through.
    setTimeout(() => container.removeEventListener('click', swallow, { capture: true }), 400);
    if (a !== b) onMove(a, b);
  };
  // Once lifted, the finger drags the row, not the page.
  const touchmove = (e: TouchEvent) => {
    if (lifted) e.preventDefault();
  };
  const menu = (e: Event) => {
    if (row) e.preventDefault();
  };
  container.addEventListener('pointerdown', down);
  container.addEventListener('pointermove', move);
  container.addEventListener('pointerup', up);
  container.addEventListener('pointercancel', reset);
  container.addEventListener('touchmove', touchmove, { passive: false });
  container.addEventListener('contextmenu', menu);
  return () => {
    reset();
    container.removeEventListener('pointerdown', down);
    container.removeEventListener('pointermove', move);
    container.removeEventListener('pointerup', up);
    container.removeEventListener('pointercancel', reset);
    container.removeEventListener('touchmove', touchmove);
    container.removeEventListener('contextmenu', menu);
  };
}

/** reorderable on the element `ref` holds, with the latest handlers. */
export function useReorder(
  ref: RefObject<HTMLElement | null>,
  onMove: (from: number, to: number) => void,
  onLift?: () => void,
  handle?: string,
  withMenu = false,
) {
  const latest = useRef({ onMove, onLift });
  latest.current = { onMove, onLift };
  useBoundElement(
    ref,
    (el) =>
      reorderable(
        el,
        (a, b) => latest.current.onMove(a, b),
        () => latest.current.onLift?.(),
        handle,
        withMenu,
      ),
    `${handle ?? ''}|${withMenu}`,
  );
}
