// @vitest-environment happy-dom
// 2026-12-22: on the iPhone, scrolling the Budget list from its top with a finger left Available to Budget frozen where it
// rested, over the group header, while the search above it scrolled away; it snapped into place after the finger lifted.
// Fixed stand-ins (src/ui/tabs/budget/gestures.ts) now stand only at the top or while the list is pulled past it.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, useRef } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { usePullToRefresh } from '../../src/ui/tabs/budget/gestures';

function List() {
  const ref = useRef<HTMLDivElement>(null);
  usePullToRefresh(ref, true, async () => undefined);
  return createElement(
    'div',
    { ref, className: 'tab-scroller' },
    createElement('div', { className: 'budget-search-exit', 'aria-hidden': true }),
    createElement('div', { className: 'budget-search' }, createElement('input', { placeholder: 'Search categories' })),
    createElement(
      'div',
      { className: 'budget-pager' },
      createElement(
        'div',
        { className: 'budget' },
        createElement('button', { type: 'button', className: 'atb' }, 'Available to Budget'),
      ),
    ),
  );
}

let scroller: HTMLElement;
let top = 0;
const standIns = () => scroller.parentElement!.children.length - 1;
const pill = () => scroller.querySelector<HTMLElement>('.atb')!;
const touch = (type: string, y: number) => {
  const e = new Event(type, { bubbles: true });
  Object.assign(e, { touches: type === 'touchend' ? [] : [{ clientX: 100, clientY: y }] });
  scroller.dispatchEvent(e);
};
const scrollTo = (y: number) => {
  top = y;
  scroller.dispatchEvent(new Event('scroll'));
};

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(createElement(List), document.getElementById('app')!));
  scroller = document.querySelector('.tab-scroller')!;
  top = 0;
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top });
  // happy-dom lays nothing out: the pill needs a width to be found as the month on show's.
  Object.defineProperty(pill(), 'offsetWidth', { value: 361 });
});

it('a finger scrolling down from the top moves the real pill, not a frozen copy of it', () => {
  touch('touchstart', 600);
  touch('touchmove', 597);
  expect(standIns()).toBe(0);
  scrollTo(30);
  expect(standIns()).toBe(0);
  expect(pill().style.opacity).toBe('');
});

it('a finger landing on a list already scrolled holds nothing', () => {
  scrollTo(30);
  touch('touchstart', 600);
  expect(standIns()).toBe(0);
});

it('a search still shrunk by its scroll-away is stood in for at its full size', () => {
  const search = scroller.querySelector<HTMLElement>('.budget-search')!;
  // Flung back to the top: the animation's last frame still shrinks it, unless something stronger holds it at rest.
  search.getBoundingClientRect = () => {
    const atRest = search.style.getPropertyPriority('transform') === 'important' && search.style.transform === 'none';
    return new DOMRect(16, 100, atRest ? 361 : 339, atRest ? 44 : 31);
  };
  touch('touchstart', 300);
  const standIn = document.querySelector<HTMLElement>('.budget-search.pull-stand-in')!;
  expect([standIn.style.width, standIn.style.height]).toEqual(['361px', '44px']);
  expect(search.style.transform).toBe('');
});

it('a pull holds the search still as well as the pill, and hands both back once scrolled', () => {
  touch('touchstart', 300);
  touch('touchmove', 340);
  scrollTo(-40);
  expect(standIns()).toBe(2);
  expect(document.querySelector('.budget-search.pull-stand-in')?.textContent).toBe('Search categories');
  expect(document.querySelector('.pull-stand-in input, button.pull-stand-in')).toBeNull();
  scrollTo(20);
  expect(standIns()).toBe(0);
  expect(scroller.querySelector<HTMLElement>('.budget-search')?.style.opacity).toBe('');
});
