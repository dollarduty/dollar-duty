// @vitest-environment happy-dom
// Opening or shutting the inspector moved the budget twice (2026-12-05, one month shown): the page's new width came from a
// ResizeObserver, whose update React drew a frame later, so the first frame gave all of the inspector's 300px to the names
// (796→496px) and the next gave the figure columns their share (496→631px). The width now lands before the paint:
// committed by the time the observer's callback returns.
import { createElement, useRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { useElementWidth } from '../../src/desktop/ui/element-width';

const observers: ResizeObserverCallback[] = [];
const Real = globalThis.ResizeObserver;
globalThis.ResizeObserver = class {
  constructor(callback: ResizeObserverCallback) {
    observers.push(callback);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  globalThis.ResizeObserver = Real;
  document.body.innerHTML = '';
});

function Shows() {
  const page = useRef<HTMLDivElement>(null);
  const width = useElementWidth(page);
  return createElement('div', { ref: page }, String(width));
}

test('a new width is drawn before the frame is painted, not a frame later', () => {
  const host = document.body.appendChild(document.createElement('div'));
  let room = 1455;
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Shows)));
  const page = host.firstElementChild as HTMLElement;
  Object.defineProperty(page, 'clientWidth', { get: () => room });
  // The hook's own observer, as the browser calls it after layout: the inspector opened and took 300px.
  room = 1155;
  observers.at(-1)!([], {} as ResizeObserver);
  expect(page.textContent).toBe('1155');
  root.unmount();
});
