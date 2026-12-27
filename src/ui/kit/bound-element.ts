// Listeners on the element a ref holds, for hooks that are given the ref and don't draw the element themselves. React
// can swap that element for a new one while the component stays (a row gaining a wrapper, a list drawn only once it has
// rows), and an effect keyed on the ref object never hears of it: the new element would be left with no listeners.
import { type RefObject, useLayoutEffect, useRef } from 'react';

/**
 * Runs `bind` on the element `ref` holds, and again on whichever element takes its place; what `bind` returns undoes
 * it. A changed `key` binds again too. `bind` keeps what it closed over, so read changing values through a ref.
 */
export function useBoundElement<T extends HTMLElement>(
  ref: RefObject<T | null>,
  bind: (el: T) => () => void,
  key: unknown = null,
) {
  const bound = useRef<{ el: T; key: unknown; undo: () => void } | null>(null);
  // After every render: two comparisons when nothing changed.
  useLayoutEffect(() => {
    const el = ref.current;
    if (bound.current?.el === el && bound.current?.key === key) return;
    bound.current?.undo();
    bound.current = el ? { el, key, undo: bind(el) } : null;
  });
  useLayoutEffect(
    () => () => {
      bound.current?.undo();
      bound.current = null;
    },
    [],
  );
}
