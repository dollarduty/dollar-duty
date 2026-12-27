// The desktop's sidebar, the real one, in every state the design loop looks at. Drawn on the
// Budget page, as it always sits beside one.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { notIn } from './ink';
import { STATES } from './states';

const meta = { title: 'Desktop/Sidebar', render: desktopAt({ hash: '#/schedules' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
export const Empty: Story = { ...STATES.empty };
/** Forty accounts more. */
export const Dense: Story = { ...STATES.dense };
export const LongNames: Story = { ...STATES.longNames };
export const LargeAndNegative: Story = { ...STATES.large };
export const Dark: Story = { ...STATES.large, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.large, globals: { dir: 'rtl' } };
export const Zoom200: Story = { ...STATES.large, globals: { viewport: { value: 'zoom200', isRotated: false } } };

/** The arrows that fold a group are quiet; what acts shares one colour: the accent in dark, cream on light's navy (look.css --d-side-press). */
export const CommandsSayPress: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.dd-side-add')).not.toBeNull());
    await expect(notIn(canvasElement, '--d-side-press', ['.dd-side-add', '.dd-acct-edit'])).toEqual([]);
    await expect(notIn(canvasElement, '--d-side-text-2', ['.dd-acct-caret'])).toEqual([]);
  },
};
export const CommandsSayPressDark: Story = { ...CommandsSayPress, globals: { theme: 'dark' } };

/** The sidebar's button is over the pages, the budget's name not in the sidebar; folded, the button is where it was. */
export const FoldsInPlace: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const side = within(await waitFor(() => canvas.getByRole('navigation', { name: 'Sidebar' })));
    const fold = canvas.getByRole('button', { name: 'Collapse sidebar' });
    const was = fold.getBoundingClientRect();
    await expect(canvasElement.querySelector('.dd-side .dd-budget-name')).toBeNull();
    await expect(was.bottom).toBeLessThanOrEqual(side.getByRole('link', { name: 'Budget' }).getBoundingClientRect().top);
    fold.click();
    const back = await canvas.findByRole('button', { name: 'Expand sidebar' });
    const is = back.getBoundingClientRect();
    await expect([is.left, is.top]).toEqual([was.left, was.top]);
    back.click();
    await canvas.findByRole('button', { name: 'Collapse sidebar' });
  },
};
