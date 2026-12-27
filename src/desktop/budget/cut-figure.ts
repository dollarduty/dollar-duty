// A figure in the budget table wider than its column (the columns' width comes from the window, never from the
// figures: budget-grid figureWidth) is cut at the column's end and fades out there (budget.css .money[data-cut]), so
// its last digit sits on the same edge as every whole figure's, as YNAB's do, while the fade says there is more
// (without this, a "…" left a cut figure 6-8px short of that edge). A cut figure also says itself whole in its tooltip,
// and a screen reader always hears it whole. A pill keeps its "…": it fills its column, so it lines up anyway.

/** Whether `el` draws less than its text: its content runs past its box. An inline box (no width of its own) never is. */
export function isCut(el: Element): boolean {
  return el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
}

/** The plain figures in `root` that can be cut: every figure cell's, but a pill's, and a month's Ready to Assign
 *  (without this, at 1024px a ₹10,00,00,01,151.40 lost its last digits to a plain clip, with nothing to say so). */
const figures = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>('td.num .money, .dd-atb-figure > .money')].filter(
    (m) => !m.closest('.dd-avail'),
  );

/** Marks `money` cut or whole: its fade (data-cut) and its tooltip, its full text, only while it is cut. */
export function markCut(money: HTMLElement): void {
  const cut = isCut(money);
  if (cut !== money.hasAttribute('data-cut')) money.toggleAttribute('data-cut', cut);
  if (cut) money.title = money.textContent ?? '';
  else if (money.hasAttribute('title')) money.removeAttribute('title');
}

/** Marks every plain figure in `root`. */
export function markCutFigures(root: ParentNode): void {
  for (const money of figures(root)) markCut(money);
}

/** Marks the figure in the cell holding `target`: on hover and keyboard focus an Assigned figure has less room (it
 *  keeps clear of the chevron and clock), and more again after. */
export function markCellOf(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const cell = target.closest('td.num');
  if (cell) for (const money of figures(cell)) markCut(money);
}

/**
 * Keeps `table`'s figures marked: now, when the table's width changes (the window, the months shown), when its rows or
 * figures change, when its type changes (Compact, a class or style), and once the web fonts are in. Each pass waits for
 * the next frame, so a burst of changes is one pass. Its own marks (data-cut, title) are not watched. Returns the undo.
 */
export function watchCutFigures(table: HTMLElement): () => void {
  let frame = 0;
  const pass = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      markCutFigures(table);
    });
  };
  const sized = new ResizeObserver(pass);
  sized.observe(table, { box: 'content-box' });
  const changed = new MutationObserver(pass);
  changed.observe(table, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  document.fonts?.ready.then(pass);
  pass();
  return () => {
    cancelAnimationFrame(frame);
    sized.disconnect();
    changed.disconnect();
  };
}
