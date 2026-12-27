// Object constancy for the register: when a row changes place (an edited date sorts it elsewhere, a new transaction
// pushes the rest down, a deleted one lets them close up), each row on screen glides from where it was to where it is,
// so the eye can follow it instead of hunting for it. FLIP: the rows are measured after every redraw; a row whose place
// differs from the last measure is drawn back where it was and let go, in a transform only.
//
// It moves only when the order changed under the same list: not on a new sort, filter or account (`list`), when the
// whole register rearranges and following each row would be noise, as Finder and Mail redraw a re-sort at once; and not
// when many rows jump at once (a sync bringing in a batch). A row that only grew (a split opened) moves the ones under
// it at once, as before. Reduced motion makes the glide 1ms (look.css's --d-dur-move).
import { type RefObject, useLayoutEffect, useRef } from 'react';
import { motionMs } from './motion';

/** A row that jumps further than this many rows is one the eye follows; more than MOST_JUMPS of them is a rearrangement. */
const JUMP_ROWS = 1.5;
const MOST_JUMPS = 3;

/** Each transaction's rows in `body` (its own, then its split lines, which carry no id), by the transaction's id. */
function rowsById(body: HTMLElement): Map<string, HTMLElement[]> {
  const out = new Map<string, HTMLElement[]>();
  let rows: HTMLElement[] | null = null;
  for (const row of body.children) {
    if (!(row instanceof HTMLElement)) continue;
    const id = row.dataset.splitOf;
    if (id) {
      rows = [row];
      out.set(id, rows);
    } else rows?.push(row);
  }
  return out;
}

/** Glides the rows of `body` to their new places after a redraw that moved them; `list` names what the rows are. */
export function useFlip(body: RefObject<HTMLElement | null>, list: string) {
  const last = useRef<{ list: string; order: string[]; tops: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const rows = rowsById(el);
    const order = [...rows.keys()];
    const tops = new Map(order.map((id) => [id, rows.get(id)?.[0]?.offsetTop ?? 0]));
    const was = last.current;
    last.current = { list, order, tops };
    if (!was || was.list !== list) return;
    // The rows both redraws show, in each one's order: the same order, and nothing came or went, is no move.
    const kept = order.filter((id) => was.tops.has(id));
    const keptBefore = was.order.filter((id) => tops.has(id));
    if (kept.length === order.length && kept.length === was.order.length && kept.every((id, i) => keptBefore[i] === id))
      return;
    const first = rows.get(order[0])?.[0];
    const rowHeight = first?.offsetHeight || 30;
    const moves = kept
      .map((id) => ({ id, dy: (was.tops.get(id) ?? 0) - (tops.get(id) ?? 0) }))
      .filter((m) => Math.abs(m.dy) >= 1);
    if (moves.filter((m) => Math.abs(m.dy) > rowHeight * JUMP_ROWS).length > MOST_JUMPS) return;
    // Only what is on screen, or comes onto it: a glide nobody sees costs a frame for nothing.
    const duration = motionMs('--d-dur-move');
    for (const { id, dy } of moves) {
      for (const row of rows.get(id) ?? []) {
        const box = row.getBoundingClientRect();
        if (box.bottom < 0 && box.bottom + dy < 0) continue;
        if (box.top > innerHeight && box.top + dy > innerHeight) continue;
        row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
          duration,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
        });
      }
    }
  });
}
