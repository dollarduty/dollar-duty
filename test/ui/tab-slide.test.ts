// @vitest-environment happy-dom
// Tabs slide as a pager (shell/tab-slide.ts). As a view transition the slide showed pictures of the screen, which turned
// the tab bar see-through and held taps for half a second; the live pages now move under the live dock.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installIos } from '../../src/ui/kit';
import { tabStep } from '../../src/ui/shell/tab-slide';
import { SYNC_STATES } from '../../src/ui/fixtures/demo';
import { AppScreen, statusLoader } from '../../src/ui/fixtures/screen';

installIos();

type Doc = { startViewTransition?: unknown };
type Move = { page: Element; frames: { translate?: string }[]; end: () => void };
let root: HTMLElement;
let moves: Move[];
const viewTransition = vi.fn();
const animate = Element.prototype.animate;

const pages = () => [...root.querySelectorAll('.tab-page')];
const onShow = () => pages().filter((p) => !p.hasAttribute('inert'));
const tab = (name: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('.tabbar button')].find((b) => b.textContent?.trim().startsWith(name))!;
const endSlides = () => {
  for (const m of moves) m.end();
};
const tap = (name: string) => act(async () => tab(name).click());

const motion = (reduced: boolean) => {
  const real = matchMedia;
  vi.stubGlobal('matchMedia', (q: string) => (q.includes('reduced-motion') ? { matches: reduced } : real(q)));
};

beforeEach(async () => {
  moves = [];
  (document as Doc).startViewTransition = viewTransition;
  // An animation that runs until the test ends it
  Element.prototype.animate = function (this: Element, frames: unknown) {
    let end = () => {};
    const finished = new Promise<void>((r) => (end = r));
    if (this.classList.contains('tab-page')) moves.push({ page: this, frames: frames as Move['frames'], end });
    return { finished, cancel: end, play() {}, pause() {} } as unknown as Animation;
  };
  // test/support/dom.ts asks for reduced motion; these want the slide
  motion(false);
  const loaded = await statusLoader(SYNC_STATES.offline)();
  root = document.body.appendChild(document.createElement('div'));
  await act(async () => render(createElement(AppScreen, { loaded }), root));
});
afterEach(async () => {
  await act(async () => render(null, root));
  root.remove();
  Element.prototype.animate = animate;
  (document as Doc).startViewTransition = undefined;
  vi.unstubAllGlobals();
});

it('slides both pages a whole width, edge to edge, with the dock outside them', async () => {
  const dock = root.querySelector('.dock')!;
  await tap('Reports');
  expect(tab('Reports').classList.contains('on')).toBe(true);
  const w = window.innerWidth;
  expect(moves.map((m) => m.frames.map((f) => f.translate))).toEqual([
    ['0px 0', `${-w}px 0`],
    [`${w}px 0`, '0px 0'],
  ]);
  expect(root.querySelector('.dock')).toBe(dock);
  expect(dock.closest('.tab-page')).toBeNull();
  expect(dock.querySelectorAll('.add-fab')).toHaveLength(1);
  expect(viewTransition).not.toHaveBeenCalled();

  await act(async () => endSlides());
  expect(pages()).toHaveLength(1);
  expect(root.querySelector('.budget-pager')).toBeNull();
  expect(root.querySelector('.sliding')).toBeNull();
});

it('takes a tap mid-slide at once, and never leaves an older tab behind', async () => {
  await tap('Reports');
  expect(pages()).toHaveLength(2);
  await tap('Accounts');
  await tap('Budget');
  expect(tab('Budget').classList.contains('on')).toBe(true);
  expect(onShow()).toHaveLength(1);
  expect(onShow()[0].querySelector('.budget-pager')).not.toBeNull();
  await act(async () => endSlides());
  expect(pages()).toEqual(onShow());
  expect(root.querySelector('.sliding')).toBeNull();
});

it('with reduced motion the tab chosen shows at once', async () => {
  motion(true);
  await tap('Reports');
  expect(moves).toEqual([]);
  expect(pages()).toHaveLength(1);
});

it('moves toward the tab chosen, and the other way right to left', () => {
  const order = ['budget', 'activity', 'accounts', 'reports'];
  expect(tabStep(order, 'budget', 'reports', false)).toBe(1);
  expect(tabStep(order, 'accounts', 'activity', false)).toBe(-1);
  expect(tabStep(order, 'activity', 'activity', false)).toBe(0);
  expect(tabStep(order, 'budget', 'reports', true)).toBe(-1);
});
