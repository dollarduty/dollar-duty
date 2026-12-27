// @vitest-environment happy-dom
// Don’t Split takes the lines away while their page is still sliding off (src/ui/sheets/entry/entry-pages.tsx).
import '../support/dom';
import { expect, it, vi } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { openEntry } from '../support/entry-sheet';

const account = {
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
};
const lists = {
  accounts: [account],
  categories: [{ id: 'FOOD', name: 'Food', group: 'Everyday', income: false }],
  payees: [],
  months: [],
  newTransactionAccount: 'CHK',
  today: '2026-10-22',
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Parameters<typeof openEntry>[0];

it('keeps the page it slides away, once the lines are gone', async () => {
  const sheet = await openEntry(lists);
  await sheet.push('Category');
  await sheet.push('Split Across Categories');
  const page = sheet.host.querySelector('ios-page[data-page="split"]');
  expect(page).not.toBeNull();
  // Held in the middle of going back: here the slide takes no time at all.
  const nav = sheet.host.querySelector('ios-nav-stack') as unknown as { pop: () => void };
  const pop = vi.spyOn(nav, 'pop').mockImplementation(() => {});
  await sheet.push('Don’t Split');
  expect(pop).toHaveBeenCalledOnce();
  // A page drawn anew in its place would leave the sheet stuck on it.
  expect(sheet.host.querySelector('ios-page[data-page="split"]')).toBe(page);
});
