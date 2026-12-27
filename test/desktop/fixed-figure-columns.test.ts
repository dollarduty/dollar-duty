// 2026-12-16: one large figure (an Assigned of $123,456,789.12) widened every figure column of every month, as the
// columns were measured to hold their widest figure. YNAB's never do: its three columns are a share of its table at any
// amount (measured on app.ynab.com: 18% each, 15% expanded), and a figure wider than its column is cut. Ours now take
// their width from the window alone. A plain figure wider than its column is cut at the column's end, the edge every
// whole figure ends on, and fades there ("…" left it 6-8px short of that edge); a pill keeps its "…". A cut figure is
// cut at its end in either direction, says itself whole in its tooltip, and on hover keeps clear of the Assigned
// cell's chevron and clock.
// @vitest-environment happy-dom
import { cellText } from '../../src/desktop/budget/table-look';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';
import * as grid from '../../src/desktop/model/budget-grid';
import { isCut, markCellOf, markCutFigures } from '../../src/desktop/budget/cut-figure';

const ROOT = `${process.cwd()}/`;
const read = (p: string) => readFileSync(`${ROOT}${p}`, 'utf8');
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style' && !r.contexts.length);
const value = (selector: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;

describe('the figure columns take their width from the window, never from the figures', () => {
  it('figureWidth takes the window, the count of months and the names: no figure', () => {
    // Its third argument was the widest figure's floor, which widened the columns; it is the names' width now, which
    // never does: a 2000px floor made 2000px columns, 2000px of names leave them at their least.
    expect(grid.figureWidth(1000, 1, 2000)).toBe(grid.FIGURE_MIN);
    expect(grid.figureWidth(1000, 1, 2000)).toBeLessThanOrEqual(grid.figureWidth(1000, 1, 200));
  });
  it('the page measures no figure for them, and eases no column to a new width', () => {
    const css = read('src/desktop/budget/budget.css');
    expect(css).not.toMatch(/\.dd-figure-probe|\.dd-cols-easing/);
  });
  it('the placeholder sizes its columns the same way', () => {
    const reading = read('src/desktop/app/Reading.tsx');
    expect(reading).toMatch(/figureWidth\(width, count, names\)/);
    expect(reading).not.toMatch(/sizes\?\.least/);
  });
  it('at its narrowest a column holds a pill of −$9,999.99 with its mark whole, and one month holds the strip', () => {
    // 79px for "-$9,999.99" in the figures' type (measured 2026-12-16, 14px semibold), the pill's 7px padding a side,
    // its 12px mark and 3px gap, its 1px margin and the cell's 5px padding a side.
    expect(grid.FIGURE_MIN).toBeGreaterThanOrEqual(79 + 14 + 12 + 3 + 1 + 10);
    expect(3 * grid.FIGURE_MIN).toBeGreaterThanOrEqual(grid.STRIP_MIN);
  });
});

describe('a plain figure wider than its column is cut on the column’s edge and fades; a pill ends in "…"', () => {
  it('Activity, the group totals, Uncategorized and the hidden rows clip, with no "…" (table-look cellText)', () => {
    // In a Payment cell's column the figure is a flex item: without a greatest width it ran out of the cell.
    expect(cellText).toMatchObject({ overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100%' });
    expect(cellText.textOverflow).toBeUndefined();
  });
  it('a cut figure fades over its end, drawn no further than its content box, where whole figures end', () => {
    expect(value('table.dd-budget td.num .money[data-cut]', 'text-overflow')).toBe('clip');
    expect(value('table.dd-budget td.num .money[data-cut]', 'mask')).toBe('linear-gradient(to right, black calc(100% - 14px), transparent) content-box');
  });
  it('a pill: its figure gives way with "…", its mark and arrow stay', () => {
    expect(value('.dd-avail > .money', 'overflow')).toBe('hidden');
    expect(value('.dd-avail > .money', 'text-overflow')).toBe('ellipsis');
    expect(value('.dd-avail > .money', 'min-width')).toBe('0');
  });
  it('an Assigned figure is cut on the figure itself, left to right, so a right-to-left page cuts its end, not its start', () => {
    // The button's own text-overflow cut at the line's end in its direction: "…,456,789.12" right to left.
    expect(value('[data-budget-cell] > .money', 'display')).toBe('block');
    expect(value('[data-budget-cell] > .money', 'overflow')).toBe('hidden');
    expect(value('.money', 'direction')).toBe('ltr');
  });
});

describe('on hover an Assigned figure keeps clear of the chevron and the clock', () => {
  const hover = "[data-budgeted]:is(:hover, :has([aria-expanded='true'])) > [data-budget-cell]";
  const hoverClock = "[data-budgeted]:has(> .dd-moves-mark):is(:hover, :has([aria-expanded='true'])) > [data-budget-cell]";
  it('as far as the chevron alone, or the clock’s glyph and a gap, past its own 4px padding', () => {
    expect(value(hover, 'padding-inline-start')).toBe(`${grid.ASSIGNED_LEAD_CHEVRON + 4}px`);
    expect(value(hoverClock, 'padding-inline-start')).toBe(`${grid.ASSIGNED_LEAD + 4}px`);
  });
  it('for keyboard focus too, as the clock shows for it', () => {
    expect(value('td.num:has(:focus-visible) [data-budgeted] > [data-budget-cell]', 'padding-inline-start')).toBe(`${grid.ASSIGNED_LEAD_CHEVRON + 4}px`);
    expect(value('td.num:has(:focus-visible) [data-budgeted]:has(> .dd-moves-mark) > [data-budget-cell]', 'padding-inline-start')).toBe(`${grid.ASSIGNED_LEAD + 4}px`);
  });
  it('the chevron sits at the cell’s start, mirrored right to left, on the clock’s side', () => {
    const menu = read('src/desktop/budget/BudgetedMenu.tsx');
    expect(menu).toMatch(/insetInlineStart: -1,/);
    expect(menu).not.toMatch(/\bleft: -1,/);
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
    const td = cell('<div data-budgeted><button data-budget-cell><span class="money">$123,456,789.12</span></button></div>', { '.money': [90, 126] });
    markCellOf(td.querySelector('button'));
    expect(td.querySelector('.money')?.hasAttribute('data-cut')).toBe(true);
  });
  it('a pill is left to its "…" and its own tooltip', () => {
    const td = cell('<button><span class="dd-avail"><span class="money">$123,456,789.12</span></span></button>', { '.money': [70, 114] });
    markCutFigures(td);
    expect(td.querySelector('.money')?.hasAttribute('data-cut')).toBe(false);
    expect(td.querySelector('.money')?.hasAttribute('title')).toBe(false);
  });
  it('the table keeps them marked as it changes, and for the cell under the pointer or the keyboard', () => {
    const table = read('src/desktop/budget/CategoryTable.tsx');
    expect(table).toMatch(/watchCutFigures\(table\.current\)/);
    expect(table).toMatch(/onPointerOver=\{remark\} onPointerOut=\{remark\} onFocus=\{remark\} onBlur=\{remark\}/);
    // Its own marks are not watched, or marking would loop.
    expect(read('src/desktop/budget/cut-figure.ts')).toMatch(/attributeFilter: \['class', 'style'\]/);
  });
});
