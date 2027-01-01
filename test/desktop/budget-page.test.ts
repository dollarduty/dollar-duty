// @vitest-environment happy-dom
// The desktop Budget page as a person works it: the corner's buttons and search, the rows' switch, the view's keys, and
// the months. Drawn whole, over a budget made here.
import { act } from '../support/render';
import { closePage, click as press, key, openPage, settle } from '../support/desktop-page';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BudgetPage } from '../../src/desktop/budget/BudgetPage';
import { FIGURE_MIN, namesWidth, PAGE_PADDING, tableMinWidth } from '../../src/desktop/model/budget-grid';
import { deleteCategoryWords } from '../../src/engine/budget/changes';

const ENTITIES: Record<string, unknown>[] = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C2', masterCategoryId: 'M1', name: 'Power', sortableIndex: 1 },
  { entityType: 'masterCategory', entityId: 'MasterCategory/__Hidden__', name: 'Hidden Categories', sortableIndex: 9 },
  {
    entityType: 'category',
    entityId: 'H1',
    masterCategoryId: 'MasterCategory/__Hidden__',
    name: 'Bills ` Old rent ` M1',
    sortableIndex: 0,
  },
  {
    entityType: 'category',
    entityId: 'H2',
    masterCategoryId: 'MasterCategory/__Hidden__',
    name: 'Bills ` Older ` M1',
    sortableIndex: 1,
  },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  ...['09', '10', '11', '12'].map((m) => ({
    entityType: 'monthlyBudget',
    entityId: `MB/2026-${m}`,
    month: `2026-${m}-01`,
    monthlySubCategoryBudgets: [],
  })),
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -10,
    payeeId: 'P1',
    categoryId: 'C1',
    cleared: 'Uncleared',
    accepted: true,
  },
  ...[
    ['T2', 'C2', -7],
    ['T3', 'H1', -3],
    ['T4', 'H2', -4],
  ].map(([entityId, categoryId, amount]) => ({
    entityType: 'transaction',
    entityId,
    accountId: 'CHK',
    date: '2026-10-02',
    amount,
    payeeId: 'P1',
    categoryId,
    cleared: 'Uncleared',
    accepted: true,
  })),
];

let host: HTMLElement;
const $ = <E extends HTMLElement>(selector: string) => host.querySelector<E>(selector);
const button = (name: string) => $<HTMLButtonElement>(`button[aria-label^="${name}"]`);
const capped = () =>
  [...host.querySelectorAll('.dd-month-card[data-inspected]')].map((c) => c.getAttribute('data-month'));

async function type(field: HTMLInputElement, words: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, words);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}
/** How focus was given to what `selector` finds after `work`: each call's arguments. */
async function focusGiven(selector: string, work: () => Promise<void>) {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  await work();
  const el = $(selector);
  const given = focus.mock.calls.filter((_, i) => focus.mock.contexts[i] === el);
  focus.mockRestore();
  return given;
}

const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const showThree = () => key({ key: '3', code: 'Digit3', altKey: true, metaKey: mac, ctrlKey: !mac });

beforeEach(async () => {
  host = await openPage(ENTITIES, createElement(BudgetPage));
});
afterEach(closePage);

describe('the corner', () => {
  it('names Undo, Redo and Recent Moves, which are icons alone', () => {
    for (const name of ['Nothing to undo', 'Nothing to redo', 'Recent Moves']) {
      expect(button(name)?.textContent, name).toBe('');
      expect(button(name)?.querySelector('svg'), name).not.toBeNull();
    }
  });
  it('has no View options button', () => {
    expect(button('View options')).toBeNull();
  });
  it('searches with no drop-down, and gives the keyboard back to its icon when the field folds', async () => {
    await press(button('Search categories'));
    const field = $<HTMLInputElement>('.dd-corner input[type="search"]');
    expect(field?.placeholder).toBe('Search categories');
    expect(field?.getAttribute('role')).not.toBe('combobox');
    expect(document.activeElement).toBe(field);
    await key({ key: 'Escape' }, field!);
    expect($('.dd-corner input[type="search"]')).toBeNull();
    expect(document.activeElement).toBe($('.dd-corner-find'));
  });
  it('has a close button in the open search, which clears it and shrinks it back into its icon', async () => {
    await press(button('Search categories'));
    await type($<HTMLInputElement>('.dd-corner input[type="search"]')!, 'rent');
    expect($('tr[data-category-row="C2"]')).toBeNull();
    // Nothing is laid out here: the width the field had.
    Object.defineProperty($('.dd-corner-search'), 'offsetWidth', { value: 240 });
    const given = await focusGiven('.dd-corner-find', () => press(button('Close search')));
    expect($('.dd-corner input[type="search"]')).toBeNull();
    expect($('tr[data-category-row="C2"]')).not.toBeNull();
    expect($('.dd-corner-find')?.style.getPropertyValue('--dd-search-was')).toBe('240px');
    // What was typed goes with the shrinking field, unread.
    expect($('.dd-corner-find [aria-hidden="true"]:not(svg)')?.textContent).toBe('rent');
    expect(document.activeElement).toBe($('.dd-corner-find'));
    // The icon is in the pinned header: a focus that scrolls moved the table up each time.
    expect(given).toEqual([[{ preventScroll: true }]]);
  });
  it('keeps an empty search open on the way to its close button, and folds it when focus leaves both', async () => {
    await press(button('Search categories'));
    const field = $<HTMLInputElement>('.dd-corner input[type="search"]')!;
    const leaveFor = async (to: HTMLElement | null) => {
      await act(() => field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to })));
      await settle();
    };
    await leaveFor(button('Close search'));
    expect($('.dd-corner input[type="search"]')).toBe(field);
    await leaveFor(button('Recent Moves'));
    expect($('.dd-corner input[type="search"]')).toBeNull();
  });
  it('gives the keyboard back to Add group without scrolling, as that is in the pinned header too', async () => {
    await press(button('Add group'));
    const field = $<HTMLInputElement>('input[aria-label="New group name"]')!;
    const given = await focusGiven('.dd-corner-add', () => key({ key: 'Escape' }, field));
    expect(document.activeElement).toBe($('.dd-corner-add'));
    expect(given).toEqual([[{ preventScroll: true }]]);
  });
});

describe('a search', () => {
  it('chooses rows, never a figure: each total is of all its group has', async () => {
    // Available is the last of a month's three figures.
    const totals = () =>
      [...host.querySelectorAll('tr.dd-group')].map((r) => r.querySelectorAll('td.num')[2]?.textContent);
    const rows = () =>
      [...host.querySelectorAll<HTMLElement>('tr[data-category-row]')].map((r) => r.dataset.categoryRow);
    const before = totals();
    expect(before).toEqual(['−$17.00', '−$7.00']);
    await press(button('Search categories'));
    await type($<HTMLInputElement>('.dd-corner input[type="search"]')!, 'rent');
    expect(rows()).toEqual(['C1', 'H1']);
    expect(totals()).toEqual(before);
  });
});

describe('the rows', () => {
  it('list the hidden categories by their own row’s arrow', async () => {
    const hidden = () => $('tr[data-category-row="H1"]');
    expect(hidden()).toBeNull();
    await press(button('Expand Hidden Categories'));
    expect(hidden()).not.toBeNull();
    await press(button('Collapse Hidden Categories'));
    expect(hidden()).toBeNull();
  });
  it('show the selected month’s bar however many months show', async () => {
    const said = () => $('tr[data-category-row="C1"] .dd-bar')?.getAttribute('aria-label');
    if (!said()) await press(button('Progress bars'));
    await showThree();
    expect(said()).toMatch(/^October/);
    await act(() =>
      $('.dd-month-card[data-month="2026-11"]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })),
    );
    await settle();
    const cell = host.querySelectorAll('tr[data-category-row="C1"] td.num')[3];
    await act(() => cell.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    await settle();
    expect(said()).toMatch(/^November/);
  });
  it('are drawn one of three ways', async () => {
    const pressed = () =>
      [...host.querySelectorAll('.dd-rows-control button')].map(
        (b) => `${b.getAttribute('aria-label')} ${b.getAttribute('aria-pressed')}`,
      );
    await press(button('Compact'));
    expect(pressed()).toEqual(['Progress bars false', 'Rows false', 'Compact true']);
    await press(button('Rows'));
    expect(pressed()).toEqual(['Progress bars false', 'Rows true', 'Compact false']);
    await press(button('Progress bars'));
    expect(pressed()).toEqual(['Progress bars true', 'Rows false', 'Compact false']);
  });
});

describe('a name', () => {
  const category = (id: string) => $<HTMLElement>(`tr[data-category-row="${id}"] [data-name-edit]`)!;
  const group = () => $<HTMLElement>('tr[data-group-row="M1"] [data-name-edit]')!;
  const field = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  const inCard = (words: string) =>
    [
      ...(document
        .querySelector('input[aria-label$=" name"]')
        ?.closest('[role="dialog"]')
        ?.querySelectorAll('button') ?? []),
    ].find((b) => b.textContent === words);

  it('opens its card when clicked, to type a new name over, and opens no figure', async () => {
    await press(category('C1'));
    expect(field('Category name')?.value).toBe('Rent');
    expect(field('Category name')?.closest('[role="dialog"]')?.getAttribute('aria-label')).toBe('Edit Rent');
    expect($('.dd-budget-field')).toBeNull();
    await type(field('Category name')!, 'Mortgage');
    await press(inCard('OK'));
    expect(field('Category name')).toBeNull();
    expect(category('C1').textContent).toBe('Mortgage');
  });
  it('opens its card by Enter and by a right-click, and a click beside it still opens the figure', async () => {
    await key({ key: 'Enter' }, category('C1'));
    expect(field('Category name')).not.toBeNull();
    await press(inCard('Cancel'));
    await act(() => category('C1').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    await settle();
    expect(field('Category name')).not.toBeNull();
    await press(inCard('Cancel'));
    await press($('tr[data-category-row="C1"] th.dd-name'));
    expect($('.dd-budget-field')).not.toBeNull();
  });
  it('asks before its card’s Delete deletes', async () => {
    await press(category('C2'));
    await press(inCard('Delete'));
    expect(document.body.textContent).toContain(deleteCategoryWords('Power', true));
    expect($('tr[data-category-row="C2"]')).not.toBeNull();
  });
  it('renames a group from its card without folding it, which a click beside the name still does', async () => {
    await press(group());
    expect($('tr[data-category-row="C1"]')).not.toBeNull();
    await type(field('Group name')!, 'Home');
    await key({ key: 'Enter' }, field('Group name')!);
    expect(group().textContent).toBe('Home');
    await press($('tr[data-group-row="M1"] [data-name-row]'));
    expect($('tr[data-category-row="C1"]')).toBeNull();
  });
});

describe('the figures', () => {
  it('pick a row when clicked in its Available or Activity cell, while the figure itself opens its card', async () => {
    const row = (id: string) => $<HTMLElement>(`tr[data-category-row="${id}"]`)!;
    const cells = (id: string) => row(id).querySelectorAll<HTMLElement>('td.num');
    await press(cells('C1')[2]);
    expect(row('C1').dataset.selected).toBe('true');
    await press(cells('C2')[1]);
    expect(row('C2').dataset.selected).toBe('true');
    expect(row('C1').dataset.selected).toBeUndefined();
    expect(document.querySelector('.dd-activity')).toBeNull();
    await press(cells('C1')[1].querySelector('a'));
    expect(document.querySelector('.dd-activity')).not.toBeNull();
    expect(row('C1').dataset.selected).toBeUndefined();
    expect(row('C2').dataset.selected).toBe('true');
  });
});

describe('the keys', () => {
  it('⇧⌘. opens and shuts the hidden categories', async () => {
    const toggle = () => key({ key: '.', code: 'Period', shiftKey: true, metaKey: mac, ctrlKey: !mac });
    await toggle();
    expect(localStorage.getItem('dd.desktop.showHidden')).toBe('1');
    await toggle();
    expect(localStorage.getItem('dd.desktop.showHidden')).not.toBe('1');
  });
});

describe('the months', () => {
  it('cap the selected one while several show, the inspector open or not', async () => {
    expect(capped()).toEqual([]);
    await showThree();
    expect(host.querySelectorAll('.dd-month-card[data-month]')).toHaveLength(3);
    expect(capped()).toEqual(['2026-10']);
  });
  it('mark a month gone by as past even shown alone, so its Available to Budget goes quiet', async () => {
    const tense = () => $('.dd-month-head[data-month]')?.dataset.tense;
    expect(tense()).toBe('now');
    await key({ key: 'ArrowLeft' });
    expect(tense()).toBe('past');
  });
  it('are paged without scrolling the page up or down', async () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const before = $('.dd-month-card[data-month]')?.dataset.month;
    await key({ key: 'ArrowRight' });
    expect($('.dd-month-card[data-month]')?.dataset.month).not.toBe(before);
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });
  it('take their least width from the names’ column and the least a figure may be, never from the figures', () => {
    // Nothing is laid out here, so the page is 0 wide.
    expect($('.dd-budget-wrap')?.style.getPropertyValue('--dd-page-least')).toBe(
      `${tableMinWidth(1, FIGURE_MIN, namesWidth(0, 0, 0)) + PAGE_PADDING}px`,
    );
  });
});
