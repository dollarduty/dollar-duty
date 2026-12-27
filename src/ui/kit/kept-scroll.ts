// A tab's list comes back where it was left: switch to another tab and back and the scroller is at the same place, as
// iOS's own tabs keep theirs. Kept for the session in the app's UI memory.
import { type RefObject, useLayoutEffect } from 'react';

/**
 * Puts `el` at the place kept under `key` (the top when none is), and keeps its place there from then on. Returns the
 * cleanup, which stores the place last scrolled to: by then the element may be out of the page, where it reads 0.
 */
export function keepScroll(el: HTMLElement, places: Map<string, number>, key: string): () => void {
  el.scrollTop = places.get(key) ?? 0;
  // iOS reads below zero while it bounces past the top; that is the top.
  let top = Math.max(0, el.scrollTop);
  const keep = () => {
    top = Math.max(0, el.scrollTop);
  };
  el.addEventListener('scroll', keep, { passive: true });
  return () => {
    el.removeEventListener('scroll', keep);
    places.set(key, top);
  };
}

/** keepScroll for the element in `ref`, once `key` is set (null: nothing to keep yet, such as a list still loading). */
export function useKeptScroll(ref: RefObject<HTMLElement | null>, places: Map<string, number>, key: string | null) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || key === null) return;
    return keepScroll(el, places, key);
  }, [key]);
}
