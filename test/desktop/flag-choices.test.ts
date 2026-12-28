// @vitest-environment happy-dom
// The register's flag menu picks with a digit, as new YNAB's does: 0 clears the flag, 1 to 6 are the flags in order.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { FlagChoices } from '../../src/desktop/accounts/FlagMenu';
import { FLAGS } from '../../src/engine/budget/model';
import { act, render } from '../support/render';

const host = document.body.appendChild(document.createElement('div'));
afterEach(() => act(() => render(null, host)));

it('0 picks no flag and 1 to 6 the flags in order; 7, and a digit with ⌘, pick nothing', async () => {
  const picked: (string | null)[] = [];
  await act(() =>
    render(
      createElement(FlagChoices, { names: {}, onEdit: () => undefined, onPick: (flag) => void picked.push(flag) }),
      host,
    ),
  );
  const press = (key: string, metaKey = false) =>
    act(
      () =>
        void host
          .querySelector('[role=menu]')!
          .dispatchEvent(new KeyboardEvent('keydown', { key, metaKey, bubbles: true, cancelable: true })),
    );
  for (const key of '01234567') await press(key);
  await press('1', true);
  expect(picked).toEqual([null, ...FLAGS]);
});

it('calls a named flag by its name, and offers to edit them', async () => {
  let editing = 0;
  await act(() =>
    render(
      createElement(FlagChoices, {
        names: { Red: 'Refund due' },
        onPick: () => undefined,
        onEdit: () => void editing++,
      }),
      host,
    ),
  );
  const items = [...host.querySelectorAll<HTMLElement>('[role^=menuitem]')];
  const words = items.map((i) => i.textContent ?? '');
  expect(words.some((w) => w.startsWith('Refund due'))).toBe(true);
  expect(words.some((w) => w.startsWith('Red'))).toBe(false);
  expect(words.some((w) => w.startsWith('Orange'))).toBe(true);
  await act(() => items.find((i) => i.textContent?.startsWith('Edit flags'))?.click());
  expect(editing).toBe(1);
});
