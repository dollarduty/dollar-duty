// A figure drawn to fit its fixed-width column, by src/ui/kit/fit-text.ts's rule. The column is the element's
// parent; the element itself may be a pill with padding and an icon, which the room leaves out.
//
// Measuring a figure means setting its text and reading its width, and every read after a write makes the browser lay
// out the page again. A month of the budget holds dozens of figures and the pager draws three months, so each one
// measuring on its own cost hundreds of layouts when the tab opened. Instead every figure that needs fitting joins one
// pass, run before the frame is drawn: all are reset, then all read, then all try their next size together, so the
// page is laid out once a round, and most figures fit at their own size in the first.
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { type Fit, fitSteps } from './fit-text';

interface Figure {
  /** The figure back at its full text and styled size. */
  reset(): void;
  /** Its room and base size, read once every figure is reset; null when its column has no width to fit. */
  start(): { steps: Generator<[string, number], Fit, number>; base: number } | null;
  text: HTMLElement;
  column: HTMLElement;
  /** The column's width when last fitted. */
  last: number;
}

const waiting = new Set<Figure>();
const byColumn = new Map<Element, Set<Figure>>();
// One observer for every column, so a change of screen or text size refits them all in one pass.
let observer: ResizeObserver | null = null;

function observe(figure: Figure) {
  if (typeof ResizeObserver !== 'function') return () => undefined;
  // The column's width follows the text size and the screen width; refit when either changes.
  observer ??= new ResizeObserver((entries) => {
    for (const { target } of entries)
      for (const f of byColumn.get(target) ?? []) if (f.column.clientWidth !== f.last) refit(f);
  });
  const { column } = figure;
  const figures = byColumn.get(column) ?? new Set();
  if (!figures.size) {
    byColumn.set(column, figures);
    observer.observe(column, { box: 'content-box' });
  }
  figures.add(figure);
  return () => {
    figures.delete(figure);
    if (figures.size) return;
    byColumn.delete(column);
    observer?.unobserve(column);
  };
}

function refit(figure: Figure) {
  if (waiting.size === 0) queueMicrotask(fitWaiting);
  waiting.add(figure);
}

function fitWaiting() {
  const figures = [...waiting].filter((f) => f.text.isConnected);
  waiting.clear();
  for (const f of figures) f.reset();
  const runs = figures.flatMap((f) => {
    const run = f.start();
    return run ? [{ ...run, text: f.text, step: run.steps.next() }] : [];
  });
  let trying = runs;
  while (trying.length) {
    for (const r of trying) {
      const [value, size] = r.step.value as [string, number];
      r.text.textContent = value;
      r.text.style.fontSize = `${size}px`;
    }
    const widths = trying.map((r) => r.text.getBoundingClientRect().width);
    trying.forEach((r, i) => {
      r.step = r.steps.next(widths[i]);
    });
    trying = trying.filter((r) => !r.step.done);
  }
  for (const r of runs) {
    const f = r.step.value as Fit;
    r.text.textContent = f.text;
    r.text.style.fontSize = f.size < r.base ? `${f.size}px` : '';
  }
}

export function FitText({
  full,
  whole,
  className: cls,
  label,
  children,
}: {
  full: string;
  /** `full` without its decimals, when they are all zero; null otherwise. */
  whole: string | null;
  className: string;
  /** What a screen reader says for it: the full figure unless the caller says more. */
  label?: string;
  /** Drawn after the figure, inside the same box (the carried-forward arrow). */
  children?: ReactNode;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const b = box.current;
    const t = text.current;
    const column = b?.parentElement;
    if (!b || !t || !column) return;
    // The figure's text is set here, not by React, because measuring means trying both forms in place.
    const figure: Figure = {
      text: t,
      column,
      last: -1,
      reset() {
        t.style.fontSize = '';
        t.textContent = full;
      },
      start() {
        // Fractional widths: clientWidth and offsetWidth round, which is enough to clip a pixel.
        const columnWidth = column.getBoundingClientRect().width;
        figure.last = column.clientWidth;
        // No width, no layout to fit (a hidden row, or a DOM without layout such as the tests' happy-dom): leave the
        // full figure and skip the style reads; the observer below refits once the column has a width.
        if (!columnWidth) return null;
        const base = parseFloat(getComputedStyle(t).fontSize) || 15;
        const s = getComputedStyle(b);
        const c = getComputedStyle(column);
        // getBoundingClientRect, not offsetWidth: the arrow is an SVG element, which has no offsetWidth.
        const others = [...b.children]
          .filter((e) => e !== t)
          .reduce((w, e) => w + e.getBoundingClientRect().width + (parseFloat(s.columnGap) || 0), 0);
        const pads = [s.paddingLeft, s.paddingRight, c.paddingLeft, c.paddingRight].reduce(
          (sum, p) => sum + (parseFloat(p) || 0),
          0,
        );
        return { steps: fitSteps(full, whole, columnWidth - pads - others, base), base };
      },
    };
    // Shown full until the pass, which runs before the frame is drawn.
    figure.reset();
    refit(figure);
    const unobserve = observe(figure);
    return () => {
      waiting.delete(figure);
      unobserve();
    };
  }, [full, whole]);
  return (
    <span ref={box} className={cls} role="img" aria-label={label ?? full}>
      <span ref={text} className="fit-text money" />
      {children}
    </span>
  );
}
