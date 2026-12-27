// @vitest-environment happy-dom
// The docs at their addresses: each page has its own, Back returns to the one before, and the old help's links still land.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSettings } from '../../src/engine/prefs';
import { DocsSite } from '../../src/ui/shell/docs-site';
import { act, render } from '../support/render';

let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('scrollTo', () => {});
});
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

async function open(address: string) {
  history.replaceState(null, '', address);
  const kept = new Map<string, string>();
  const settings = createSettings(
    {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    } as never,
    { prefix: 't.', defaultAppKey: '' },
  );
  host = document.body.appendChild(document.createElement('div'));
  await act(() => render(createElement(DocsSite, { settings }), host));
}
const title = () => host.querySelector('h1')?.textContent;
const link = (name: string) =>
  [...host.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent === name) as HTMLAnchorElement;
const click = (el: HTMLElement, how: MouseEventInit = {}) =>
  act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...how })));

it('gives each page its address and its name in the tab', async () => {
  await open('/docs');
  expect(title()).toBe('Getting started');
  await click(link('Budgeting your money'));
  expect(title()).toBe('Budgeting your money');
  expect(location.pathname).toBe('/docs/budgeting');
  expect(document.title).toMatch(/^Budgeting your money/);
  expect(document.activeElement?.textContent).toBe('Budgeting your money');
});

it('goes back to the page before', async () => {
  await open('/docs/start');
  await click(link('Budgeting your money'));
  history.replaceState(null, '', '/docs/start');
  await act(() => void window.dispatchEvent(new Event('popstate')));
  expect(title()).toBe('Getting started');
});

it('leaves a click with Command to the browser, which opens a tab', async () => {
  await open('/docs/start');
  await click(link('Budgeting your money'), { metaKey: true });
  expect(title()).toBe('Getting started');
});

it('lands an old help link on its page, under the page’s own address', async () => {
  await open('/docs#overspending');
  expect(title()).toBe('Overspending and credit cards');
  expect(location.pathname + location.hash).toBe('/docs/overspending');
});

it('opens the group of the page shown, and folds it', async () => {
  await open('/docs/sync');
  const group = [...host.querySelectorAll<HTMLButtonElement>('.docs-group')].find(
    (b) => b.textContent === 'Sync and data safety',
  ) as HTMLButtonElement;
  expect(host.querySelector('.docs-side [aria-current="page"]')?.textContent).toBe('Sync, Dropbox and working offline');
  expect(host.querySelectorAll('.docs-group[aria-expanded="true"]')).toHaveLength(1);
  await click(group);
  expect(host.querySelector('.docs-side [aria-current="page"]')).toBeNull();
});
