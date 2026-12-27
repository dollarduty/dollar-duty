// @vitest-environment happy-dom
// Two pages opened and closed quickly, as when a payee and then a category are picked: the first page's clean-up, 300 ms
// after it left, stopped the second page's slide off before its first frame, and that page stayed open (2026-12-27).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineNavStack, type IosNavStack } from '../../src/ui/kit/nav-stack';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('a page that is leaving keeps leaving when an earlier page’s clean-up was due', () => {
  defineNavStack();
  const page = () => document.createElement('ios-page');
  const stack = document.createElement('ios-nav-stack') as IosNavStack;
  const changed = () => stack.shadowRoot?.querySelector('slot:not([name])')?.dispatchEvent(new Event('slotchange'));
  // The owner takes off the page that left, as every sheet does.
  stack.addEventListener('pop', (e) => {
    (e as CustomEvent<{ page: HTMLElement }>).detail.page.remove();
    changed();
  });
  const push = () => {
    const top = page();
    top.getAnimations = () => [
      { animationName: stack.hasAttribute('popping') ? 'pop' : 'push' } as unknown as Animation,
    ];
    stack.append(top);
    changed();
    return top;
  };
  stack.append(page());
  document.body.append(stack);
  changed();

  const payee = push();
  stack.pop();
  payee.dispatchEvent(new AnimationEvent('animationend', { animationName: 'pop' }));
  expect(stack.depth).toBe(1);

  vi.advanceTimersByTime(290);
  const category = push();
  stack.pop();
  vi.advanceTimersByTime(20);
  expect(stack.hasAttribute('popping'), 'still sliding off').toBe(true);
  category.dispatchEvent(new AnimationEvent('animationend', { animationName: 'pop' }));
  expect(stack.depth).toBe(1);
});
