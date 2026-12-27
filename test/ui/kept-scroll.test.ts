// @vitest-environment happy-dom
// Switching from Budget or Accounts to another tab and back put the list at its top; Activity alone kept its place. The
// tabs now keep how far down they were (src/ui/kit/kept-scroll.ts), as iOS's own tabs do.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keepScroll } from '../../src/ui/kit/kept-scroll';

const scroller = () => {
  const el = document.createElement('div');
  let top = 0;
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
  return el;
};
const scrollTo = (el: HTMLElement, top: number) => {
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
};

describe('a tab’s list kept where it was left', () => {
  it('comes back at the place it was left, read before it left the page', () => {
    const places = new Map<string, number>();
    const first = scroller();
    const leave = keepScroll(first, places, 'b|budget');
    scrollTo(first, 420);
    first.scrollTop = 0; // out of the page, an element reads 0
    leave();
    const again = scroller();
    keepScroll(again, places, 'b|budget');
    expect(again.scrollTop).toBe(420);
  });

  it('starts at the top when nothing was kept, and keeps iOS’s bounce above the top as the top', () => {
    const places = new Map<string, number>();
    const el = scroller();
    el.scrollTop = 300;
    const leave = keepScroll(el, places, 'b|accounts');
    expect(el.scrollTop).toBe(0);
    scrollTo(el, -40);
    leave();
    expect(places.get('b|accounts')).toBe(0);
  });

  it('is used by the Budget list, the Accounts list and an open account', () => {
    const budget = readFileSync('src/ui/tabs/budget/budget-tab.tsx', 'utf8');
    const accounts = readFileSync('src/ui/tabs/accounts/accounts-view.tsx', 'utf8');
    expect(budget).toMatch(/useKeptScroll\(scroller, memory\.scrollPlace/);
    expect(accounts).toMatch(/useKeptScroll\(listPage, memory\.scrollPlace/);
    expect(accounts).toMatch(/useKeptScroll\(registerPage, memory\.scrollPlace/);
  });
});
