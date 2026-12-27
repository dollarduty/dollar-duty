// @vitest-environment happy-dom
// Opening the Budget tab drew three months before its slide could start. The month on show is drawn first; those beside
// it come once the screen is still, or as a finger lands, in time for its swipe (tabs/budget/pager.tsx).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screenMoves } from '../../src/ui/kit/screen-still';
import { act } from '../support/render';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';

let plan: ReturnType<typeof mountPlan>;
let slideEnds: (() => void) | undefined;

const slide = () => screenMoves(new Promise<void>((r) => (slideEnds = r)));
const frames = () => act(() => new Promise((r) => setTimeout(r, 80)));
const openTab = () =>
  mountPlan({
    categories: [category('A1', 'Group A')],
    months: ['2026-09', '2026-10', '2026-11'].map((m) => monthOf(m, { A1: [0, 0, 0] })),
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) });
});
afterEach(async () => {
  slideEnds?.();
  plan.unmount();
  await frames();
  clearPhone();
  vi.useRealTimers();
});

it('the months beside the one on show wait for the tab’s slide to end', async () => {
  slide();
  plan = openTab();
  await frames();
  expect(plan.pages()).toEqual(['shown']);
  await act(() => slideEnds?.());
  await frames();
  expect(plan.pages()).toEqual(['before', 'shown', 'after']);
});

it('a finger that lands during the slide finds them there', async () => {
  slide();
  plan = openTab();
  await frames();
  await act(() =>
    plan.root
      .querySelector('.cat-group')!
      .dispatchEvent(
        Object.assign(new Event('touchstart', { bubbles: true }), { touches: [{ clientX: 200, clientY: 300 }] }),
      ),
  );
  expect(plan.pages()).toEqual(['before', 'shown', 'after']);
});

it('without a slide they follow the first frame', async () => {
  plan = openTab();
  expect(plan.pages()).toEqual(['shown']);
  await frames();
  expect(plan.pages()).toEqual(['before', 'shown', 'after']);
});
