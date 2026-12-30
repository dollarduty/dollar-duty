// @vitest-environment happy-dom
// Sortable table heads look sortable before a click: the column the list is in (the table's natural order too) shows
// its arrow always, and the other heads show a faint arrow on hover or keyboard focus. The natural column reports its
// order to a screen reader, and a click on it flips to the other direction instead of dead-clicking ascending.
import { readFileSync } from 'node:fs';
import { createElement, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { nextSort, type Sort, SortHead } from '../../src/desktop/kit/sort';

const NATURAL: Sort = { key: 'name', dir: 'asc' };

function Table() {
  const [sort, setSort] = useState<Sort>(null);
  const by = (key: string) => setSort(nextSort(sort, key, NATURAL));
  return createElement(
    'table',
    null,
    createElement(
      'thead',
      null,
      createElement(
        'tr',
        null,
        createElement(SortHead, { id: 'name', sort, natural: NATURAL, onSort: by, children: 'Name' }),
        createElement(SortHead, { id: 'category', sort, natural: NATURAL, onSort: by, children: 'Category' }),
      ),
    ),
  );
}

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = '';
});

function mount(): { host: HTMLElement; heads: HTMLTableCellElement[]; buttons: HTMLButtonElement[] } {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  flushSync(() => root?.render(createElement(Table)));
  return { host, heads: [...host.querySelectorAll('th')], buttons: [...host.querySelectorAll('button')] };
}

const click = (button: HTMLButtonElement) => flushSync(() => button.click());

describe('a sortable column head', () => {
  it('shows the natural column’s arrow and aria-sort while the table is in its own order', () => {
    const { heads, buttons } = mount();
    const [name, category] = heads;
    expect(name.getAttribute('aria-sort')).toBe('ascending');
    expect(name.dataset.sort).toBe('natural');
    expect(name.querySelector('.dd-sort-arrow.rtl-mirror')).not.toBeNull();
    expect(category.hasAttribute('aria-sort')).toBe(false);
    expect(category.dataset.sort).toBeUndefined();
    // Every head carries its arrow; the stylesheet reveals the sorted/natural one and fades the others in on hover/focus.
    expect(buttons.every((b) => b.querySelector('.dd-sort-arrow'))).toBe(true);
    const css = readFileSync(`${process.cwd()}/src/desktop/kit/kit.css`, 'utf8');
    expect(css).toMatch(/th\[data-sort='natural'\] > \.dd-sort-head \.dd-sort-arrow\s*\{[^}]*opacity: 1/);
    expect(css).toMatch(/th\[data-sort='sorted'\] > \.dd-sort-head \.dd-sort-arrow\s*\{[^}]*opacity: 1/);
    expect(css).toMatch(
      /th:hover > \.dd-sort-head \.dd-sort-arrow,\s*\.dd-sort-head:focus-visible \.dd-sort-arrow\s*\{[^}]*opacity: 0\.45/,
    );
    expect(css).toMatch(/\.rtl-mirror:dir\(rtl\)\s*\{\s*scale: -1 1/);
  });

  it('sorts on a press anywhere in the head, not only on its words', () => {
    const { heads } = mount();
    const [, category] = heads;
    flushSync(() => category.click());
    expect(category.getAttribute('aria-sort')).toBe('ascending');
  });

  it('flips a natural ascending column to descending on the first click, then turns it with each click', () => {
    const { heads, buttons } = mount();
    const [name, category] = heads;
    click(buttons[0]);
    expect(name.getAttribute('aria-sort')).toBe('descending');
    expect(name.dataset.sort).toBe('sorted');
    click(buttons[0]);
    expect(name.getAttribute('aria-sort')).toBe('ascending');
    expect(name.dataset.sort).toBe('sorted');
    click(buttons[0]);
    expect(name.getAttribute('aria-sort')).toBe('descending');
    expect(name.dataset.sort).toBe('sorted');
    click(buttons[1]);
    expect(category.getAttribute('aria-sort')).toBe('ascending');
    expect(name.hasAttribute('aria-sort')).toBe(false);
    expect(name.dataset.sort).toBeUndefined();
  });

  it('leaves columns without a natural order ascending first, and a natural descending table flips to ascending', () => {
    expect(nextSort(null, 'category', NATURAL)).toEqual({ key: 'category', dir: 'asc' });
    expect(nextSort(null, 'date', { key: 'date', dir: 'desc' })).toEqual({ key: 'date', dir: 'asc' });
    expect(nextSort({ key: 'date', dir: 'asc' }, 'date', { key: 'date', dir: 'desc' })).toEqual({
      key: 'date',
      dir: 'desc',
    });
    expect(nextSort({ key: 'date', dir: 'desc' }, 'date', { key: 'date', dir: 'desc' })).toEqual({
      key: 'date',
      dir: 'asc',
    });
  });
});
