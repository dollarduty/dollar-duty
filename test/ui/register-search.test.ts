// @vitest-environment happy-dom
// A register's search (src/ui/sheets/entry/register-search.tsx): the drop-down shows while the field has focus and a
// tap puts its filter in the search; the Dates button shows while the search is open, and All Dates is no filter.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, useState } from 'react';
import { expect, it } from 'vitest';
import type { MonthRange, SearchSuggestion } from '../../src/engine/budget/view';
import { SearchBox } from '../../src/ui/kit';
import {
  DatesButton,
  SearchSuggestions,
  useRegisterDates,
  useSearchSuggestions,
} from '../../src/ui/sheets/entry/register-search';

const view = {};
const budget = {
  searchSuggestions: (_: string, text: string): SearchSuggestion[] =>
    text.endsWith('sh')
      ? [
          { prefix: 'Payee: ', description: 'Shop', text: 'Payee: Shop' },
          { prefix: 'Dates', description: '(Enter dates as MM/DD/YYYY)', text: null },
        ]
      : [],
  registerMonths: (): MonthRange => ({ from: '2026-01', to: '2026-10' }),
};
let chosen: (r: MonthRange) => void = () => undefined;

function Register() {
  const [query, setQuery] = useState('flag: Red, sh');
  const suggest = useSearchSuggestions(budget, 'ACC', query, view);
  const dates = useRegisterDates(budget, 'ACC', view, '2026-10-26', 'en-US');
  chosen = dates.choose;
  return createElement(
    'div',
    null,
    createElement(SearchBox, {
      value: query,
      label: 'Search',
      onInput: setQuery,
      onFocus: suggest.focus,
      onBlur: suggest.blur,
    }),
    (suggest.focused || query.trim() || dates.range) && createElement(DatesButton, { dates, onOpen: () => undefined }),
    createElement(SearchSuggestions, {
      suggestions: suggest.suggestions,
      onPick: (text: string) => setQuery(suggest.pick(text)),
    }),
    createElement('p', { id: 'range' }, JSON.stringify(dates.range)),
  );
}

const input = () => document.querySelector('input') as HTMLInputElement;
const options = () => [...document.querySelectorAll('[role="option"]')].map((b) => b.textContent);
const datesButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Dates:'));

it('shows the drop-down while the field has focus, and a tap puts the filter in place of the term being typed', async () => {
  document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(createElement(Register, null), document.getElementById('app')!));
  expect(options()).toEqual([]);

  await act(() => input().focus());
  expect(options()).toEqual(['Payee: Shop']);
  // The hint row is there to read, not to tap.
  expect(document.querySelector('.search-suggestion.hint')?.textContent).toBe('Dates(Enter dates as MM/DD/YYYY)');

  await act(() => (document.querySelector('[role="option"]') as HTMLButtonElement).click());
  expect(input().value).toBe('flag: Red, Payee: Shop, ');
  expect(options()).toEqual([]);

  await act(() => input().blur());
  expect(options()).toEqual([]);
});

it('offers Dates while the search is open, and treats the whole range as All Dates', async () => {
  document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(createElement(Register, null), document.getElementById('app')!));
  expect(datesButton()?.textContent).toBe('Dates: All Dates');

  await act(() => chosen({ from: '2026-10', to: '2026-10' }));
  expect([datesButton()?.textContent, document.getElementById('range')?.textContent]).toEqual([
    'Dates: This Month',
    '{"from":"2026-10","to":"2026-10"}',
  ]);

  await act(() => chosen({ from: '2026-01', to: '2026-10' }));
  expect([datesButton()?.textContent, document.getElementById('range')?.textContent]).toEqual([
    'Dates: All Dates',
    'null',
  ]);
});
