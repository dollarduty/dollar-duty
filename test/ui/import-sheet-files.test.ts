// @vitest-environment happy-dom
// More files arriving while Import Transactions is open (a bank answering late): the import starts over on them, so
// none is passed over for the place the first ones had reached.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { type FileAccount, readFiles } from '../../src/engine/edit';
import { ImportSheet } from '../../src/ui/tabs/accounts/import-sheet';
import { withBudget } from '../support/provider';
import { act, render } from '../support/render';

const files = (...names: string[]): FileAccount[] =>
  readFiles(
    names.map((name) => ({ name, bytes: new TextEncoder().encode('!Type:Bank\nD11/20/2026\nT-1.00\nPKiosk\n^\n') })),
    2,
  ).accounts;
const currency = currencyOf('en_US', 'USD', 'en_US');
const view = { path: 'Sample~1', accounts: [], categories: [], currency };
const budget = { path: view.path, view: () => view, importPreview: () => null };

let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
});

const show = (picked: FileAccount[]) =>
  act(() =>
    render(
      withBudget(
        createElement(ImportSheet, {
          files: picked,
          problems: [],
          accounts: [],
          // No account to go into: each file starts on Skip.
          accountId: '',
          currency,
          budget,
          onClose: () => {},
        } as unknown as Parameters<typeof ImportSheet>[0]),
      ),
      host,
    ),
  );
const says = () => host.querySelector('.ios-section-footer')?.textContent;
const next = () =>
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Next')!.click());

it('starts over on files that arrive while it is open', async () => {
  const first = files('a.qif', 'b.qif');
  await show(first);
  await next();
  expect(says()).toContain('2 of 2');
  expect(says()).toContain('b.qif');
  // Drawn again with the same files, it stays where it was.
  await show(first);
  expect(says()).toContain('b.qif');
  await show(files('c.qif', 'd.qif'));
  expect(says()).toContain('1 of 2');
  expect(says()).toContain('c.qif');
});
