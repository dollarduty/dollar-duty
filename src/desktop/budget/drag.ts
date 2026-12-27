// Dragging in the budget's category column, on the browser's own drag and drop: a category by its name, a master
// category by its row. The row under the pointer shows where it would go (a line above or below it), and the drop sends
// model/reorder.ts's move. A finger, which the browser gives no drag and drop, holds a name to lift it (ui/finger-drag.ts).
import { type DragEvent, type PointerEvent, useState } from 'react';
import { useChange, useView } from '../data/context';
import { type Dragged, dropChange, type Over } from '../model/reorder';
import { fingerDrag, useFingerTarget } from '../ui/finger-drag';

/** What is being dragged; one drag at a time, in this page. */
let dragging: Dragged | null = null;

export function dragProps(d: Dragged | null) {
  if (!d) return {};
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      dragging = d;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'category' in d ? d.category : d.group);
    },
    onDragEnd: () => {
      dragging = null;
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) =>
      fingerDrag(
        e,
        () => {
          dragging = d;
        },
        () => {
          dragging = null;
        },
      ),
  };
}

/** A row things can be dropped on: its handlers, and the line that shows where the dragged row would go. */
export function useDrop(over: Over) {
  const view = useView();
  const change = useChange();
  const [line, setLine] = useState<'above' | 'below' | null>(null);
  // A category dropped on a master category's row goes to its top, so only one line shows there.
  const placeBelow = (d: Dragged, y: number, box: DOMRect) =>
    'category' in d && 'group' in over ? true : y > box.top + box.height / 2;
  /** Shows where the dragged row would go; whether it can go there. */
  const hover = (y: number, box: DOMRect) => {
    if (!dragging) return false;
    const below = placeBelow(dragging, y, box);
    if (!dropChange(view.groups, dragging, over, below)) {
      setLine(null);
      return false;
    }
    setLine(below ? 'below' : 'above');
    return true;
  };
  const land = (y: number, box: DOMRect) => {
    setLine(null);
    const c = dragging && dropChange(view.groups, dragging, over, placeBelow(dragging, y, box));
    dragging = null;
    if (c) change(c);
  };
  const finger = useFingerTarget('category' in over ? `c:${over.category}` : `g:${over.group}`, {
    hover,
    leave: () => setLine(null),
    land,
  });
  return {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!hover(e.clientY, e.currentTarget.getBoundingClientRect())) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    },
    onDragLeave: () => setLine(null),
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      land(e.clientY, e.currentTarget.getBoundingClientRect());
    },
    // The line is drawn by budget.css on the row's cells, a table row having no box-shadow of its own.
    'data-drop': line ?? undefined,
    ...finger,
  };
}
