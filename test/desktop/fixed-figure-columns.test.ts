// 2026-12-16: one large figure (an Assigned of $123,456,789.12) widened every figure column of every month, as the
// columns were measured to hold their widest figure. YNAB's never do: its three columns are a share of its table at any
// amount (measured on app.ynab.com: 18% each, 15% expanded), and a figure wider than its column is cut. Ours now take
// their width from the window alone. A plain figure wider than its column is cut at the column's end, the edge every
// whole figure ends on, and fades there ("…" left it 6-8px short of that edge); a pill keeps its "…". A cut figure is
// cut at its end in either direction, says itself whole in its tooltip, and on hover keeps clear of the Assigned
// cell's chevron and clock.
// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import * as grid from '../../src/desktop/model/budget-grid';
import { isCut, markCellOf, markCutFigures } from '../../src/desktop/budget/cut-figure';

describe('the figure columns take their width from the window, never from the figures', () => {
  it('figureWidth takes the window, the count of months and the names: no figure', () => {
    // Its third argument was the widest figure's floor, which widened the columns; it is the names' width now, which
    // never does: a 2000px floor made 2000px columns, 2000px of names leave them at their least.
    expect(grid.figureWidth(1000, 1, 2000)).toBe(grid.FIGURE_MIN);
    expect(grid.figureWidth(1000, 1, 2000)).toBeLessThanOrEqual(grid.figureWidth(1000, 1, 200));
  });
  it('at its narrowest a column holds a pill of −$9,999.99 with its mark whole, and one month holds the strip', () => {
    // 79px for "-$9,999.99" in the figures' type (measured 2026-12-16, 14px semibold), the pill's 7px padding a side,
    // its 12px mark and 3px gap, its 1px margin and the cell's 5px padding a side.
    expect(grid.FIGURE_MIN).toBeGreaterThanOrEqual(79 + 14 + 12 + 3 + 1 + 10);
    expect(3 * grid.FIGURE_MIN).toBeGreaterThanOrEqual(grid.STRIP_MIN);
  });
});

/** A cell as the table draws one, its boxes given the widths a layout would. */
function cell(html: string, widths: Record<string, [client: number, scroll: number]>): HTMLElement {
  document.body.innerHTML = `<table><tbody><tr><td class="num">${html}</td></tr></tbody></table>`;
  for (const [selector, [client, scroll]] of Object.entries(widths)) {
    const el = document.querySelector(selector) as HTMLElement;
    Object.defineProperty(el, 'clientWidth', { value: client, configurable: true });
    Object.defineProperty(el, 'scrollWidth', { value: scroll, configurable: true });
  }
  return document.querySelector('td') as HTMLElement;
}

describe('a cut figure is marked, and says itself whole in its tooltip', () => {
  it('isCut: content past its box; an inline box never is', () => {
    const el = document.createElement('span');
    Object.defineProperty(el, 'clientWidth', { value: 0, configurable: true });
    Object.defineProperty(el, 'scrollWidth', { value: 90, configurable: true });
    expect(isCut(el)).toBe(false);
    Object.defineProperty(el, 'clientWidth', { value: 100, configurable: true });
    expect(isCut(el)).toBe(false);
    Object.defineProperty(el, 'clientWidth', { value: 80, configurable: true });
    expect(isCut(el)).toBe(true);
  });
  it('a cut figure gets data-cut and its full text as its title; a whole one loses both', () => {
    const td = cell('<a><span class="money">−$98,765,432.10</span></a>', { '.money': [76, 114] });
    markCutFigures(td);
    const money = td.querySelector('.money') as HTMLElement;
    expect(money.hasAttribute('data-cut')).toBe(true);
    expect(money.title).toBe('−$98,765,432.10');
    Object.defineProperty(money, 'scrollWidth', { value: 70 });
    markCutFigures(td);
    expect(money.hasAttribute('data-cut')).toBe(false);
    expect(money.hasAttribute('title')).toBe(false);
  });
  it('an Assigned figure, cut on its own block', () => {
    const td = cell(
      '<div data-budgeted><button data-budget-cell><span class="money">$123,456,789.12</span></button></div>',
      { '.money': [90, 126] },
    );
    markCellOf(td.querySelector('button'));
    expect(td.querySelector('.money')?.hasAttribute('data-cut')).toBe(true);
  });
  it('a pill is left to its "…" and its own tooltip', () => {
    const td = cell('<button><span class="dd-avail"><span class="money">$123,456,789.12</span></span></button>', {
      '.money': [70, 114],
    });
    markCutFigures(td);
    expect(td.querySelector('.money')?.hasAttribute('data-cut')).toBe(false);
    expect(td.querySelector('.money')?.hasAttribute('title')).toBe(false);
  });
});
