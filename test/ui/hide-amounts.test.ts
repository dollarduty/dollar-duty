// @vitest-environment happy-dom
// Hide Amounts is the whole app's: chosen on one tab it holds on every other, it keeps what the Budget tab had hidden
// before the choice was shared, and a sentence that holds a figure in plain text hides it too.
import '../support/dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Target, TargetProgress } from '../../src/engine/budget';
import { useHideAmounts, usePaintHideAmounts } from '../../src/ui/context/hide-amounts';
import { TargetCard } from '../../src/ui/tabs/budget/target-page';
import { currency } from '../support/plan';
import { clearPhone, phoneTabChoices, withBudget } from '../support/provider';
import { act, render } from '../support/render';

let root: HTMLElement | null = null;
afterEach(() => {
  if (root) render(null, root);
  root?.remove();
  root = null;
  clearPhone();
});

const target: Target = { type: 'NEED', amount: 45, cadence: 1, cadenceFrequency: 1, day: null, wholeAmount: true, targetMonth: null, created: '2026-10-01', snoozed: null };
const progress: TargetProgress = { need: 50, asks: 50, over: 0, underfunded: 30, funded: 20, left: 30, percent: 40, state: 'underfunded', due: 'month', day: 30 };

const Shell = () => {
  usePaintHideAmounts();
  return null;
};
const Tab = ({ name }: { name: string }) => {
  const [hidden, hide] = useHideAmounts();
  return createElement('button', { type: 'button', id: name, 'aria-pressed': hidden, onClick: () => hide(!hidden) });
};

function mount() {
  root = document.createElement('div');
  document.body.append(root);
  render(
    withBudget(createElement('div', null, createElement(Shell), createElement(Tab, { name: 'one' }), createElement(Tab, { name: 'two' }), createElement(TargetCard, { target, progress, currency, onOpen: () => {} }))),
    root,
  );
  return root;
}
const painted = () => document.documentElement.hasAttribute('data-hide-amounts');
const words = (el: HTMLElement) => el.querySelector('.target-row')!.textContent!;

describe('Hide Amounts', () => {
  it('is one choice for every tab, painted on the page and kept for the next open', async () => {
    let el = mount();
    expect(painted()).toBe(false);
    expect(words(el)).toMatch(/45\.00.*30\.00/);
    await act(() => el.querySelector<HTMLElement>('#one')!.click());
    expect(painted()).toBe(true);
    expect(el.querySelector('#two')!.getAttribute('aria-pressed')).toBe('true');
    expect(words(el)).not.toMatch(/\d\.\d/);
    render(null, el);
    el.remove();
    el = mount();
    expect(painted()).toBe(true);
    await act(() => el.querySelector<HTMLElement>('#two')!.click());
    expect(painted()).toBe(false);
    expect(words(el)).toMatch(/45\.00/);
  });

  it('starts from what the Budget tab kept when the choice was its own', () => {
    phoneTabChoices().set({ ...phoneTabChoices().get(), hideAmounts: true });
    mount();
    expect(painted()).toBe(true);
  });

  it('blurs every figure and unfocused amount field from the stylesheet both views load', () => {
    const css = readFileSync(join(__dirname, '../../src/styles/money.css'), 'utf8');
    expect(css).toMatch(/:root\[data-hide-amounts\] :is\(\.money, \.ios-field\[inputmode='decimal'\]\):not\(:focus,[^{]*\{\s*filter: blur/);
  });
});
