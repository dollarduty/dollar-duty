// A right-click, Shift+F10 or the menu key on a register row or one of its split's lines: the selected rows' menu
// (SelectionMenu.tsx). A field being typed in keeps the browser's.
import { type KeyboardEvent, type MouseEvent, useEffect, useRef } from 'react';
import { openRowMenu } from './SelectionMenu';

/**
 * What a row's `tr` needs to open the menu. `hasLines`: a split's lines are drawn right beneath it. `onOpen` runs just
 * before the menu opens, to select what it acts on.
 */
export function useRowMenu(hasLines: boolean, onOpen: () => void) {
  const row = useRef<HTMLTableRowElement>(null);
  const open = (tr: HTMLElement, e: Event) => {
    const target = e.target as HTMLElement;
    // Not from a popover or confirmation drawn elsewhere, whose events React passes up through the row.
    if (!tr.contains(target) || target.closest('input:not([type="checkbox"]), textarea, [contenteditable="true"]'))
      return;
    const key = e.type === 'keydown' ? (e as globalThis.KeyboardEvent) : null;
    if (key && !(key.key === 'ContextMenu' || (key.shiftKey && key.key === 'F10'))) return;
    e.preventDefault();
    // Focus is on the row while the menu is open, so closing it comes back here.
    const back = tr.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : tr.querySelector<HTMLElement>('td[data-field]');
    back?.focus({ preventScroll: true });
    onOpen();
    const box = (back ?? tr).getBoundingClientRect();
    const { clientX, clientY } = e as globalThis.MouseEvent;
    openRowMenu(tr, key ? box.left : clientX, key ? box.bottom : clientY);
  };
  // The split's lines are SplitLines' own rows, so they are listened for on the table body.
  const onLine = useRef(open);
  onLine.current = open;
  useEffect(() => {
    const body = row.current?.parentElement;
    if (!hasLines || !body) return;
    const listen = (e: Event) => {
      const tr = (e.target as HTMLElement).closest<HTMLElement>('tr.line:not([data-split-error])');
      let above: Element | null = tr;
      while (above?.classList.contains('line')) above = above.previousElementSibling;
      if (tr && above === row.current) onLine.current(tr, e);
    };
    body.addEventListener('contextmenu', listen);
    body.addEventListener('keydown', listen);
    return () => {
      body.removeEventListener('contextmenu', listen);
      body.removeEventListener('keydown', listen);
    };
  }, [hasLines]);
  const onRow = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => open(e.currentTarget, e.nativeEvent);
  return { ref: row, onContextMenu: onRow, onKeyDown: onRow };
}
