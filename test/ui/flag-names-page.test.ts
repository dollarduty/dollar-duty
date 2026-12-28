// @vitest-environment happy-dom
// Naming flags from the phone's entry sheet: the row's words, and the page that edits all six (sheets/entry/flag-names-page.tsx).
import '../support/dom';
import { afterEach, expect, it, vi } from 'vitest';
import { currencyOf } from '../../src/engine/budget/model';
import { openEntry } from '../support/entry-sheet';
import { act } from '../support/render';

const lists = {
  accounts: [{ id: 'CHK', name: 'Checking', type: 'Checking', onBudget: true, hidden: false, transactions: [] }],
  categories: [],
  payees: [],
  months: [],
  newTransactionAccount: 'CHK',
  today: '2026-10-22',
  currency: currencyOf('en_US', null, 'en_US'),
} as unknown as Parameters<typeof openEntry>[0];

let sheet: Awaited<ReturnType<typeof openEntry>>;
afterEach(() => sheet.close());
const labels = () => [...sheet.host.querySelectorAll('input[name="flag"]')].map((i) => i.getAttribute('aria-label'));
const editRow = () =>
  [...sheet.host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Edit Flags'));

it('says each flag by its name, and offers to edit them once one is picked', async () => {
  sheet = await openEntry(lists, { flags: { names: { Red: 'Tax' }, save: async () => {} } });
  expect(labels()).toEqual(expect.arrayContaining(['No flag', 'Tax (Red flag)', 'Blue']));
  expect(editRow()).toBeUndefined();
  await sheet.flag('Tax (Red flag)');
  expect(editRow()?.querySelector('.ios-row-value')?.textContent).toBe('Tax');
});

it('saves the names typed, and stays with the reason when it can’t', async () => {
  const save = vi.fn(async (_: object) => {});
  save.mockRejectedValueOnce(new Error('Naming flags needs a connection.'));
  sheet = await openEntry(lists, { flags: { names: { Red: 'Tax' }, save } });
  await sheet.flag('Blue');
  await sheet.push('Edit Flags');
  const blue = sheet.host.querySelector<HTMLInputElement>('input[aria-label="Blue flag’s name"]')!;
  await act(() => {
    blue.value = 'Work';
    blue.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const press = () => act(() => blue.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await press();
  await vi.waitFor(() => expect(sheet.host.querySelector('[role=alert]')?.textContent).toMatch('connection'));
  expect(sheet.pages()).toBe(2);
  await press();
  expect(save).toHaveBeenLastCalledWith({ Red: 'Tax', Blue: 'Work' });
  await vi.waitFor(() => expect(sheet.pages()).toBe(1));
});
