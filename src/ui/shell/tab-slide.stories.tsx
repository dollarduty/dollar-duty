// Switching tabs over the demo budget (shell/tab-slide.ts): the live pages slide edge to edge under the dock, which stays
// the same glass throughout.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { AppScreen, demoLoader, onBudget } from '../fixtures/screen';

const meta = { title: 'Shell/Tab Slide', component: AppScreen, ...onBudget(demoLoader) } satisfies Meta;
export default meta;
type Story = StoryObj;

const frame = () => new Promise<number>(requestAnimationFrame);

/** The test browser asks for reduced motion, which rightly skips the slide; this story is about the slide. */
function fullMotion() {
  const real = window.matchMedia;
  window.matchMedia = (query) => {
    const list = real.call(window, query);
    return /prefers-reduced-motion/.test(query) ? Object.create(list, { matches: { value: false } }) : list;
  };
  return () => {
    window.matchMedia = real;
  };
}

export const PagesSlideUnderTheDock: Story = {
  beforeEach: fullMotion,
  play: async ({ canvasElement }) => {
    const tab = await within(canvasElement).findByRole('button', { name: /^Reports/ });
    const pages = () => [...canvasElement.querySelectorAll('.tab-page')];
    const dock = () =>
      ['.tabbar', '.add-fab']
        .map((s) => {
          const el = canvasElement.querySelector(s) as HTMLElement;
          const { opacity, backgroundImage, backdropFilter } = getComputedStyle(el);
          const { left, top, width } = el.getBoundingClientRect();
          return [opacity, backgroundImage, backdropFilter, left, top, width].join(' ');
        })
        .join(' | ');
    const before = dock();
    tab.click();
    await waitFor(() => expect(pages()).toHaveLength(2));
    const lefts: number[] = [];
    while (pages().length === 2) {
      const [from, to] = pages().map((p) => p.getBoundingClientRect());
      // Once the slide ends, the page that left waits off the screen to be taken out
      const ended = !pages()[1].classList.contains('sliding');
      if (ended ? from.right > 0 : Math.abs(to.left - from.right) > 1) throw new Error(`the pages overlap or part: ${from.right} to ${to.left}`);
      if (dock() !== before) throw new Error(`the dock changed mid-slide: ${dock()}`);
      lefts.push(to.left);
      await frame();
    }
    // It slid, rather than jumped
    await expect(new Set(lefts).size).toBeGreaterThan(3);
    await expect(dock()).toBe(before);
    await expect(canvasElement.querySelector('.sliding')).toBeNull();
  },
};
