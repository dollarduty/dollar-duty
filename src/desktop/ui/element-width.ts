// An element's own width, kept up to date as it changes: the Budget page reads its room to choose how many months fit
// (model/budget-grid.ts). A window's width (narrow.ts) is not enough there: the sidebar takes part of it.
import { type RefObject, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** An observer whose `run` is drawn before the paint: a plain update from a ResizeObserver draws a frame late (below). */
export const resizeBeforePaint = (run: () => void) => new ResizeObserver(() => flushSync(run));

/** The element's content width in CSS pixels; 0 until it is laid out. Measured before the first paint, so nothing jumps. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      // A detached element has no computed padding (""), which would make the width NaN and the month count with it.
      if (!el.isConnected) return;
      const style = getComputedStyle(el);
      const pad = (v: string) => Number.parseFloat(v) || 0;
      setWidth(Math.max(0, Math.floor(el.clientWidth - pad(style.paddingLeft) - pad(style.paddingRight))));
    };
    read();
    // Committed before the paint: a ResizeObserver runs after layout but before paint, and a plain update there renders
    // after the frame is painted, so for one frame the old widths are drawn on the new room (without this, opening the
    // inspector gave its 300px to the names alone, 796→496px, and a frame later the figure columns took their share,
    // 496→631px; each toggle moved the table twice).
    const observer = resizeBeforePaint(read);
    observer.observe(el, { box: 'content-box' });
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
