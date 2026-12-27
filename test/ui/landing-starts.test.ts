// @vitest-environment happy-dom
// "Start with the budget you have" shows the app's own screen for whichever app a person picks, in both themes.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { expect, it } from 'vitest';
import { Starts } from '../../src/ui/landing/starts';

it('shows the import screen of the app that is picked, and a chat for an assistant', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const shown = async (id: string) => {
    await act(() => render(createElement(Starts, { id, onPick: () => {} }), host));
    return [...host.querySelectorAll('.landing-from-screen img')].map((i) =>
      decodeURIComponent(i.getAttribute('src') ?? '').replace(/.*import\//, ''),
    );
  };
  for (const id of ['ynab4', 'nynab', 'actual', 'fresh'])
    expect(await shown(id)).toEqual([`${id}-light.webp`, `${id}-dark.webp`]);
  expect(await shown('agent')).toEqual([]);
  expect(host.querySelector('.landing-chat')).not.toBeNull();
  await act(() => render(null, host));
  host.remove();
});
