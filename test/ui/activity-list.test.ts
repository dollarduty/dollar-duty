// @vitest-environment happy-dom
// The Activity tab's list (src/ui/tabs/activity): what it is narrowed to, how much of it is drawn, when the budget is
// asked for older rows, and where the tab comes back to.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Transaction } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { ActivityTab } from '../../src/ui/tabs/activity/activity-view';
import { withBudget } from '../support/provider';
import { act, render } from '../support/render';

type Props = Parameters<typeof ActivityTab>[0];

/** `n` transactions back from the 20th of `month`, over ten days at most (more are not all drawn), each with an amount of its own. */
const rows = (id: string, n: number, set: Partial<Transaction> = {}, month = '2026-12'): Transaction[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${id}${i}`,
    accountId: 'CHK',
    accountName: 'Checking',
    date: `${month}-${String(20 - Math.floor(i / Math.max(10, n / 10))).padStart(2, '0')}`,
    amount: -(i + 1),
    payee: `Shop ${id}${i}`,
    payeeId: null,
    category: 'Groceries',
    categoryId: 'groceries',
    transferAccountId: null,
    memo: null,
    cleared: true,
    reconciled: false,
    flag: null,
    split: false,
    state: 'synced',
    ...set,
  }));

const formatted = vi.fn();
const plain = currencyOf('en_US', 'USD', 'en_US');
const currency = Object.assign(Object.create(plain) as typeof plain, {
  format: (n: number) => {
    formatted(n);
    return plain.format(n);
  },
});

const view = {
  path: 'Sample~1',
  loaded: true,
  months: [],
  activity: rows('new', 40),
  activityMore: true,
  uncleared: [] as Transaction[],
  review: [] as Transaction[],
  unsent: [],
  sent: [],
  currency,
  accounts: [],
  categories: [],
  hiddenCategories: [],
  payees: [],
  hiddenPayees: [],
  scheduled: [],
  today: '2026-12-20',
  status: { kind: 'idle' },
  waiting: 0,
  notSent: null,
} as unknown as Props['view'];

const older = rows('old', 500, {}, '2026-11');
const olderRows = vi.fn((_register: string, _filter: unknown, count: number) => ({
  rows: older.slice(0, count),
  more: count < older.length,
}));
const readCounts = () => olderRows.mock.calls.map(([, , count]) => count);

const props = (patch: Partial<Props> = {}) =>
  ({
    view,
    olderRows,
    search: {
      search: (_register: string, query: string) => ({
        rows: rows(query, 250, { payee: query }),
        amounts: {},
        total: 0,
      }),
      searchSuggestions: () => [{ prefix: 'Payee: ', description: 'Rent', text: 'rent' }],
      registerMonths: () => ({ from: '2026-01', to: '2026-12' }),
    },
    exporter: {},
    categories: new Set<string>(),
    onCategories: () => {},
    autofill: {},
    onAutofill: () => {},
    onChange: () => {},
    onPayeeMode: async () => '',
    onSettings: () => {},
    reselect: 0,
    places: new Map(),
    ...patch,
  }) as unknown as Props;

/** What the page watches for coming near the screen, by element: nothing comes near until a test says so. */
const watched = new Map<Element, (entries: { isIntersecting: boolean }[]) => void>();
let host: HTMLElement;
const close = () => act(() => render(null, host));
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      mine = new Set<Element>();
      constructor(readonly report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(el: Element) {
        this.mine.add(el);
        watched.set(el, this.report);
      }
      unobserve(el: Element) {
        watched.delete(el);
      }
      disconnect() {
        for (const el of this.mine) watched.delete(el);
      }
    },
  );
  olderRows.mockClear();
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await close();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (p: Props) => act(() => render(withBudget(createElement(ActivityTab, p)), host));
const drawn = () => host.querySelectorAll('.day-section .reg-row').length;
/** Scrolls to the end of the list, which asks for more. */
const reachEnd = () =>
  act(() => {
    const end = host.querySelector('.more-pages');
    if (!end) throw new Error('the list has no more to read');
    watched.get(end)?.([{ isIntersecting: true }]);
  });
const type = (text: string) =>
  act(() => {
    const field = host.querySelector<HTMLInputElement>('input[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (words: RegExp) =>
  act(() => [...host.querySelectorAll('button')].find((b) => words.test(b.textContent ?? ''))!.click());

it('reads the register on a page at a time', async () => {
  await show(props());
  expect([drawn(), readCounts()]).toEqual([40, []]);
  await reachEnd();
  expect([drawn(), readCounts()]).toEqual([100, [60]]);
  await reachEnd();
  expect(readCounts()).toEqual([60, 120]);
  await reachEnd();
  expect(readCounts()).toEqual([60, 120, 180]);
});

it('reads twice as far each time while the category chosen adds nothing to show', async () => {
  await show(props({ categories: new Set(['rent']) }));
  for (let i = 0; i < 4; i++) await reachEnd();
  expect(readCounts()).toEqual([60, 120, 240, 480]);
});

it('goes back to single pages once a page adds rows in the category chosen', async () => {
  const found = older.map((t, i) => (i >= 60 && i < 120 ? { ...t, categoryId: 'rent' } : t));
  olderRows.mockImplementation((_register, _filter, count) => ({ rows: found.slice(0, count), more: count < 500 }));
  await show(props({ categories: new Set(['rent']) }));
  for (let i = 0; i < 4; i++) await reachEnd();
  // The second page (61 to 120) has some, so the third is one page; it adds none, so the fourth is as large again.
  expect(readCounts()).toEqual([60, 120, 180, 360]);
});

it('draws search results 100 at a time, from the first 100 again for a new search', async () => {
  await show(props());
  await type('rent');
  expect(drawn()).toBe(100);
  await reachEnd();
  expect(drawn()).toBe(200);
  await type('rents');
  expect(drawn()).toBe(100);
  await reachEnd();
  await reachEnd();
  expect(drawn()).toBe(250);
  expect(host.querySelector('.list-end')?.textContent).toBe('No more matches');
  // They are all at hand: the register is not read for them.
  expect(readCounts()).toEqual([]);
});

it('draws the first 100 again for a search picked from the suggestions', async () => {
  await show(props());
  await type('shop');
  await reachEnd();
  expect(drawn()).toBe(200);
  await act(() => host.querySelector<HTMLInputElement>('input[type=search]')!.focus());
  await act(() => host.querySelector<HTMLButtonElement>('.search-suggestion')!.click());
  expect(drawn()).toBe(100);
});

it('narrows to the uncleared or those to review, from the first 100 each time', async () => {
  const uncleared = rows('open', 150, { cleared: false });
  const review = rows('review', 120, { review: 'imported' });
  await show(props({ view: { ...view, uncleared, review } }));
  await press(/uncleared transactions/);
  expect(drawn()).toBe(100);
  await reachEnd();
  expect(drawn()).toBe(150);
  await press(/^Uncleared only/);
  expect(drawn()).toBe(40);
  await press(/to review/);
  expect(drawn()).toBe(100);
  expect(host.querySelector('.tx-payee')?.textContent).toBe('Shop review0');
  // A search is narrowed too: none of these results waits for review.
  await type('rent');
  expect([drawn(), host.querySelector('.ios-empty strong')?.textContent]).toEqual([0, 'No matches']);
});

it('draws again only the day whose rows changed', async () => {
  await show(props());
  formatted.mockClear();
  // Ten rows a day: the 15th is on the second day.
  const activity = view.activity.map((t, i) => (i === 14 ? { ...t, amount: -99 } : t));
  await show(props({ view: { ...view, activity } }));
  const asked = new Set(formatted.mock.calls.map(([n]) => -n));
  expect([...asked].sort((a, b) => a - b)).toEqual([11, 12, 13, 14, 16, 17, 18, 19, 20, 99]);
});

it('comes back where it was left, with the older rows read to get there', async () => {
  const places: Props['places'] = new Map([['Sample~1', { top: 420, count: 60 }]]);
  await show(props({ places }));
  const page = host.querySelector('ios-page')!;
  expect([page.scrollTop, drawn()]).toEqual([420, 100]);
  await reachEnd();
  page.scrollTop = 700;
  await act(() => page.dispatchEvent(new Event('scroll')));
  // Only as it opens: a change to the budget does not move it.
  page.scrollTop = 710;
  await show(props({ places, view: { ...view } }));
  expect(page.scrollTop).toBe(710);
  await close();
  expect(places.get('Sample~1')).toEqual({ top: 700, count: 120 });
});

it('keeps its place when it is left before the budget was read, with nothing yet to scroll to', async () => {
  const places: Props['places'] = new Map([['Sample~1', { top: 420, count: 60 }]]);
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockReturnValue(0);
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(() => {});
  await show(props({ places, view: { ...view, loaded: false, activity: [], activityMore: false } }));
  await close();
  expect(places.get('Sample~1')).toEqual({ top: 420, count: 60 });
});

it('leaves what waits to upload to its own section: the register’s rows of it are not listed twice', async () => {
  const waiting = rows('waiting', 1, { state: 'waiting' });
  await show(props({ view: { ...view, activity: [...waiting, ...view.activity], unsent: waiting } as never }));
  expect(host.textContent?.split('Shop waiting0').length).toBe(2);
});
