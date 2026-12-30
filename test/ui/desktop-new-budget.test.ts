// @vitest-environment happy-dom
// Desktop's New Budget has the phone's switch for whose numbers the budget follows, set as it was last picked.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Budgets } from '../../src/engine/budget/session';
import { NewBudget } from '../../src/desktop/app/NewBudget';
import { DesktopProvider } from '../../src/desktop/data/context';

let host: HTMLElement | undefined;
const close = async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
};
afterEach(close);

const button = (text: string) =>
  [...host!.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const pressed = () => host!.querySelector('[aria-pressed="true"]')?.textContent;

it('starts on the rules that fit their budgets, makes the budget on the ones picked, and keeps the pick', async () => {
  let kept: object | undefined;
  const settings = {
    section: (_name: string, defaults: object) => ({
      get: () => ({ ...defaults, ...kept }),
      set: (next: object) => {
        kept = next;
      },
    }),
  };
  const create = vi.fn(async () => '/YNAB/Shop~ABCDEF12.ynab4');
  const budgets = { create, open: vi.fn(async () => undefined), newBudgetRules: async () => 'ynab4' };
  const show = async () => {
    await close();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(DesktopProvider, {
          budgets: budgets as unknown as Budgets,
          device: { settings } as never,
          children: createElement(NewBudget, { onCancel: () => {} }),
        }),
        host!,
      ),
    );
  };
  await show();
  await vi.waitFor(() => expect(pressed()).toBe('YNAB4'));
  await act(() => button('nYNAB').click());
  const name = host!.querySelector('input')!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Shop');
    name.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(() => button('Create Budget').click());
  await vi.waitFor(() => expect(budgets.open).toHaveBeenCalled());
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Shop', rules: 'nynab' }));

  await show();
  expect(pressed()).toBe('nYNAB');
});
