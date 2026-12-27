// The starter budget's one-time tour over the Budget tab: three spotlight steps on the app's own rows, then the
// budget is left alone; finished or skipped once, its flag is kept with the budget so no device shows it again.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { starterOf } from '../../../engine/prefs/starter';
import { demoLoader, onBudget, type Loaded } from '../../fixtures/screen';
import { STARTER_TOUR_SETTING, starterTourSeen } from './starter-tour';

/** The demo budget, marked as the starter budget this phone made (or already saw its tour). */
const starter =
  (seen = false) =>
  async (): Promise<Loaded> => {
    const loaded = await demoLoader();
    const open = loaded.budgets.opened();
    starterOf(loaded.device.settings).made(open.path);
    if (seen) open.keepSettings({ [STARTER_TOUR_SETTING]: true }, {});
    return loaded;
  };

const meta = {
  title: 'Screens/Starter tour',
  ...onBudget(starter()),
} satisfies Meta;
export default meta;
type Story = StoryObj;

const page = (root: HTMLElement) =>
  waitFor(() => {
    const el = root.querySelector<HTMLElement>('.budget-page:not([inert])');
    if (!el?.querySelector('.cat-group')) throw new Error('the budget is not drawn yet');
    return el;
  });

const visible = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => {
    const box = e.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.right > 0 &&
      box.left < window.innerWidth &&
      box.bottom > 0 &&
      box.top < window.innerHeight
    );
  });

const dialogNamed = (root: HTMLElement, name: RegExp) => within(root).findByRole('dialog', { name });

/** The spotlight's hole sits round the target row or control (7px of padding), not a different one. */
const expectRingAround = async (root: HTMLElement, selector: string, index: number) => {
  const target = await waitFor(() => {
    const el = visible(selector)[index];
    if (!el) throw new Error(`no visible ${selector} at ${index}`);
    return el;
  });
  await waitFor(() => {
    const hole = root.querySelector<HTMLElement>('.st-hole');
    if (!hole) throw new Error('no spotlight hole yet');
    const h = hole.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    expect(Math.abs(h.left - Math.max(0, t.left - 7))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(h.top - Math.max(0, t.top - 7))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(h.width - Math.min(window.innerWidth, t.width + 14))).toBeLessThanOrEqual(1.5);
    expect(Math.abs(h.height - (t.height + 14))).toBeLessThanOrEqual(1.5);
  });
  return target;
};

/** The tour opens on the first step with the first category row lit, and the starter toast is gone. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    await page(canvasElement);
    const dialog = await dialogNamed(canvasElement, /Tour step 1 of 3: Swipe right on a category/);
    await expect(dialog).toBeVisible();
    await expectRingAround(canvasElement, '.cat-swipe', 0);
    await expect(within(canvasElement).queryByText(/This starter budget is yours/)).toBeNull();
  },
};

/** Next lights the second row, then the list's top row for pull-down (not Available to Budget); Done keeps the flag. */
export const StepsThroughAndFinishes: Story = {
  play: async ({ canvasElement, loaded }) => {
    const app = (loaded as { app: Loaded }).app;
    const first = await dialogNamed(canvasElement, /Tour step 1 of 3: Swipe right on a category/);
    await expectRingAround(canvasElement, '.cat-swipe', 0);
    await userEvent.click(within(first).getByRole('button', { name: 'Next' }));

    const second = await dialogNamed(canvasElement, /Tour step 2 of 3: Touch and hold a category/);
    await expectRingAround(canvasElement, '.cat-swipe', 1);
    await userEvent.click(within(second).getByRole('button', { name: 'Next' }));

    const third = await dialogNamed(canvasElement, /Tour step 3 of 3: Pull down to sync/);
    await expectRingAround(canvasElement, '.budget .cat-group', 0);
    // Available to Budget stays dim: the ring is on the list below it.
    const holeEl = canvasElement.querySelector<HTMLElement>('.st-hole');
    const atbEl = (await page(canvasElement)).querySelector<HTMLElement>('.atb');
    if (!holeEl || !atbEl) throw new Error('no ring or Available to Budget');
    const hole = holeEl.getBoundingClientRect();
    const atb = atbEl.getBoundingClientRect();
    await expect(
      hole.left <= atb.left && hole.right >= atb.right && hole.top <= atb.top && hole.bottom >= atb.bottom,
    ).toBe(false);
    await userEvent.click(within(third).getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(canvasElement.querySelector('.st-layer')).toBeNull());
    await expect(starterTourSeen(app.budgets.opened().settings())).toBe(true);
  },
};

/** Skipping closes it too and keeps the one-time flag. */
export const SkipClosesAndMarksSeen: Story = {
  play: async ({ canvasElement, loaded }) => {
    const app = (loaded as { app: Loaded }).app;
    const dialog = await dialogNamed(canvasElement, /Tour step 1 of 3/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Skip tour' }));
    await waitFor(() => expect(canvasElement.querySelector('.st-layer')).toBeNull());
    await expect(starterTourSeen(app.budgets.opened().settings())).toBe(true);
  },
};

/** A starter budget whose tour was seen (here, on another device) opens without it. */
export const SeenStarterDoesNotRepeat: Story = {
  ...onBudget(starter(true)),
  play: async ({ canvasElement }) => {
    await page(canvasElement);
    await expect(canvasElement.querySelector('.st-layer')).toBeNull();
    await expect(within(canvasElement).queryByRole('dialog')).toBeNull();
  },
};

/** An ordinary budget never gets a starter tour. */
export const NotOnOtherBudgets: Story = {
  ...onBudget(demoLoader),
  play: async ({ canvasElement }) => {
    await page(canvasElement);
    await expect(canvasElement.querySelector('.st-layer')).toBeNull();
  },
};
