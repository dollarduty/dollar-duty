// @vitest-environment happy-dom
// A page that opens to type into (Payee, Category) gets the keyboard up with the tap, through a primer that the search field
// takes over from once the page has slid in. These tests stand in for the slide: `getAnimations` reports a running animation
// until the test sends the page its `animationend`.
import { act } from '../support/render';
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { type EntryAction, opensSearchPage } from '../../src/ui/sheets/entry/entry-form';
import { openEntry } from '../support/entry-sheet';

let open: Awaited<ReturnType<typeof openEntry>> | undefined;
const nativeGetAnimations = Element.prototype.getAnimations;
afterEach(async () => {
  Element.prototype.getAnimations = nativeGetAnimations;
  await open?.close();
  open = undefined;
});

/** Every element reports one running animation, as a page does while it slides in. */
function slideInProgress() {
  Element.prototype.getAnimations = () => [{ cancel() {} }] as unknown as Animation[];
}

const primer = () => document.querySelector<HTMLInputElement>('input[enterkeyhint="done"][aria-hidden="true"]');
const searchField = () => document.querySelector<HTMLInputElement>('.ios-search input');
const pageOn = (name: string) => document.querySelector<HTMLElement>(`ios-page[data-page="${name}"]`);

const lists = {
  accounts: [
    {
      id: 'CHK',
      name: 'Checking',
      onBudget: true,
      type: 'Checking',
      note: '',
      hidden: false,
      deletable: false,
      cleared: 0,
      uncleared: 0,
      balance: 0,
      reconciled: 0,
      lastReconciled: null,
      nextCheckNumber: 1,
      toReconcile: [],
      transactions: [],
      more: false,
    },
  ],
  categories: [],
  payees: [
    { id: 'P0', name: 'Amazon', autoFillCategoryId: null, autoFillMemo: '', autoFillAmount: 0, rules: [], used: false },
  ],
  currency: currencyOf('en_US', null, 'en_US'),
  months: [],
  today: '2026-10-22',
  newTransactionAccount: 'CHK',
};

describe('the actions that open a page to type into', () => {
  it('are the pushes of Payee and Category, and a split line’s Category', () => {
    const yes: EntryAction[] = [
      { type: 'push', page: 'payee' },
      { type: 'push', page: 'category' },
      { type: 'editLineCategory', index: 0 },
    ];
    const no: EntryAction[] = [
      { type: 'push', page: 'account' },
      { type: 'push', page: 'to' },
      { type: 'push', page: 'split' },
      { type: 'push', page: 'lineCategory' },
      { type: 'kind', kind: 'in' },
    ];
    expect(yes.map(opensSearchPage)).toEqual([true, true, true]);
    expect(no.map(opensSearchPage)).toEqual([false, false, false, false, false]);
  });
});

describe('the keyboard for the Payee page', () => {
  it('is primed by the tap, and the search field takes it over once the page has slid in', async () => {
    open = await openEntry(lists);
    slideInProgress();
    await open.push('Payee');

    expect(primer()).not.toBeNull();
    expect(document.activeElement).toBe(primer());

    await act(() => {
      pageOn('payee')!.dispatchEvent(new Event('animationend'));
    });

    expect(document.activeElement).toBe(searchField());
    expect(primer()).toBeNull();
  });

  it('takes the search field at once when nothing is sliding in', async () => {
    open = await openEntry(lists);
    await open.push('Payee');

    expect(document.activeElement).toBe(searchField());
    expect(primer()).toBeNull();
  });

  it('drops the primer when the page is left before the slide ends', async () => {
    open = await openEntry(lists);
    slideInProgress();
    await open.push('Payee');
    const page = pageOn('payee')!;

    // The stack reports the page left (its Back, or a swipe), and the owner removes it.
    await act(() => {
      document.querySelector('ios-nav-stack')!.dispatchEvent(new CustomEvent('pop', { detail: { page } }));
    });

    expect(pageOn('payee')).toBeNull();
    expect(primer()).toBeNull();
  });
});
