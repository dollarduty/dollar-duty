// @vitest-environment happy-dom
// The corner over the category names was crowded: a "Categories" heading, + Group, Collapse all, a search button, a ⋯
// menu, a search that folded away, and the chips. Now the search and the chips sit beside the month cards; a line runs
// on from the one over Budgeted, Activity and Available; and under it, level with those names, the names' own head
// (Collapse all, then "Category"). The chips take the corner's first line; the search's icon, Add group, Undo and
// Redo its second. The ⋯ menu is gone (its choices are the menu bar's View → Budget), and so is the line after the month's date.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';
import * as names from '../../src/desktop/budget/CategoryNames';
import { CategoryTable } from '../../src/desktop/budget/CategoryTable';

// The repository's root: vitest runs from it (happy-dom rewrites import.meta.url).
const ROOT = `${process.cwd()}/`;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style' && !r.contexts.length);
const declared = (selector: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(selector)).flatMap((r) => r.declarations.filter((d) => d.prop === prop || d.prop.startsWith(`${prop}-`)));

const headProps = {
      groups: [],
      uncategorized: false,
      hidden: [],
      showHidden: false,
      months: [],
      figure: 100,
      names: 300,
      bars: false,
      collapsed: new Set<string>(),
      onToggle: () => {},
      addingGroup: false,
      groupNames: [],
      onAddGroup: () => true,
      onCloseNewGroup: () => {},
      fresh: null,
      onReveal: () => {},
      corner: createElement('i', { id: 'corner' }),
      cornerActions: createElement('i', { id: 'actions' }),
      monthHead: () => null,
};
const head = () => renderToStaticMarkup(createElement(CategoryTable, headProps as unknown as Parameters<typeof CategoryTable>[0]));

describe('the corner over the names', () => {
  it('sits beside the month cards, the header’s first row, so a line can run under it level with the one over the column names', () => {
    const html = head();
    expect(html).toMatch(/<thead class="dd-head"><tr class="dd-head-cards"><td class="dd-corner">.*?<i id="corner">/);
    expect(html).not.toMatch(/dd-head-strip|rowspan/i);
  });
  it('heads the names as a column, in the column names’ row: Collapse all, then “Category”', () => {
    expect(head()).toMatch(/<tr class="dd-head-names"><th scope="col" aria-label="Category" class="dd-corner-actions"><div class="dd-names-head"><i id="actions"><\/i>.*?<span class="dd-col-label">Category<\/span>/);
  });
  it('keeps the page heading over the names, in the corner beside the month cards', () => {
    const html = renderToStaticMarkup(
      createElement(CategoryTable, { ...headProps, search: createElement('i', { id: 'search' }) } as unknown as Parameters<typeof CategoryTable>[0]),
    );
    expect(html).toMatch(/<tr class="dd-head-cards"><td class="dd-corner"><i id="search"><\/i><i id="corner">/);
  });
  it('has no ⋯ menu: its choices are in the menu bar', () => {
    expect('CategoryHeaderMenu' in names).toBe(false);
  });
});

describe('the months, side by side', () => {
  it('have no page-coloured gap between them: one solid line ends each, as the names end', () => {
    expect(declared('table.dd-budget td.m-start', 'border-inline-start')).toEqual([]);
    expect(declared('table.dd-budget thead.dd-head th.dd-month-head', 'border-inline-start')).toEqual([]);
    expect(declared('table.dd-budget td.m-end', 'border-inline-end').map((d) => d.value)).toEqual(['1px solid var(--d-card-line)']);
  });
});

describe("the month card's date", () => {
  it('has no line between it and Available to Budget', () => {
    expect(declared('.dd-month-date', 'border-inline-end')).toEqual([]);
  });
  it('has its month in the same quiet ink as its year, so Available to Budget leads', () => {
    const ink = (selector: string) => declared(selector, 'color').map((d) => d.value);
    expect(ink('.dd-month-date strong')).toHaveLength(1);
    expect(ink('.dd-month-date strong')).toEqual(ink('.dd-month-date span'));
  });
});
