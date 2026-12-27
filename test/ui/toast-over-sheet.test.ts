// @vitest-environment happy-dom
// A sheet is a modal dialog: it covers the page and takes its taps, so a toast left on the page behind it could be
// neither seen nor closed. While a sheet is up the toast shows inside it, and goes back to the page as the sheet leaves.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BudgetView, Changed, Receipt } from '../../src/engine/budget/session';
import { defineSheet, type IosSheet } from '../../src/ui/kit/sheet';
import { Toast } from '../../src/ui/shell/toast';
import { act, render } from '../support/render';

const AT = '/YNAB/Home~11111111.ynab4';
const LOST: Receipt = { kind: 'not-sent', label: 'Added group Savings', reason: 'No room' };
const view = { months: [], categories: [], hiddenCategories: [], rules: 'ynab4' } as unknown as BudgetView;
let root: HTMLElement;
afterEach(() => {
  render(null, root);
  document.body.replaceChildren();
});

it('shows in the top sheet while one is up, and on the page again once it closes', async () => {
  defineSheet();
  let tell: ((c: Changed) => void) | undefined;
  const budgets = {
    watch: (l: (c: Changed) => void) => {
      tell = l;
      return () => {};
    },
  };
  root = document.createElement('div');
  document.body.append(root);
  await act(() =>
    render(
      createElement(Toast, { budgets, open: { path: AT, undoOrRedo: vi.fn(), change: vi.fn(), view: () => view } }),
      root,
    ),
  );
  const open = () => {
    const s = document.createElement('ios-sheet') as IosSheet;
    document.body.append(s);
    return s;
  };
  let first!: IosSheet;
  let second!: IosSheet;
  await act(() => {
    first = open();
  });
  await act(() => tell?.({ budget: AT, told: [LOST] } as unknown as Changed));
  expect(first.querySelector('.toast')?.textContent).toContain('Added group Savings');
  await act(() => {
    second = open();
  });
  expect(first.querySelector('.toast')).toBeNull();
  expect(second.querySelector('.toast')).not.toBeNull();
  await act(() => second.remove());
  expect(first.querySelector('.toast')).not.toBeNull();
  await act(() => first.close());
  expect(root.querySelector('.toast')).not.toBeNull();
  expect(document.querySelectorAll('.toast')).toHaveLength(1);
});
