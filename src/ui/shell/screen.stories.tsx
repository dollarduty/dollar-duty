// The signed-in app over the demo budget: the four tabs, and the toast that confirms a change and offers to take it
// back (shell/screen.tsx, shell/toast.tsx).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { demoLoader, type Loaded, onBudget } from '../fixtures/screen';
import { Main } from './screen';

const meta = {
  title: 'Screens/App',
  component: Main,
  ...onBudget(demoLoader),
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

export const Budget: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findAllByText('Available to Budget')).not.toHaveLength(0);
  },
};

export const Tabs: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tab = (name: RegExp) => canvas.getByRole('button', { name });
    await userEvent.click(tab(/^Activity/));
    await waitFor(() => expect(tab(/^Activity/)).toHaveClass('on'));
    await userEvent.click(tab(/^Accounts$/));
    await waitFor(() => expect(tab(/^Accounts$/)).toHaveClass('on'));
    await userEvent.click(tab(/^Reports$/));
    await waitFor(() => expect(tab(/^Reports$/)).toHaveClass('on'));
    await userEvent.click(tab(/^Budget$/));
    await waitFor(() => expect(tab(/^Budget$/)).toHaveClass('on'));
    await expect(await canvas.findAllByText('Available to Budget')).not.toHaveLength(0);
  },
};

/** The + stands at the menu bar's end, on its line, and the chosen tab's capsule keeps one gap to the bar's edge. */
export const Dock: Story = {
  play: async ({ canvasElement }) => {
    const add = await waitFor(() => {
      const button = canvasElement.querySelector<HTMLElement>('.dock .add-fab');
      if (!button) throw new Error('no +');
      return button;
    });
    const box = (selector: string) => (canvasElement.querySelector(selector) as HTMLElement).getBoundingClientRect();
    const [bar, plus, chosen] = [box('.tabbar'), add.getBoundingClientRect(), box('.tabbar button.on')];
    await expect(plus.left).toBeGreaterThan(bar.right);
    await expect(plus.top).toBeCloseTo(bar.top, 0);
    await expect(plus.height).toBeCloseTo(bar.height, 0);
    const gap = chosen.top - bar.top;
    await expect(chosen.left - bar.left).toBeCloseTo(gap, 0);
    await expect(bar.bottom - chosen.bottom).toBeCloseTo(gap, 0);
  },
};

/** On a wide window a long message is no wider than the menu bar and its +, and stops at two lines until tapped. */
export const LongToast: Story = {
  globals: { viewport: { value: 'desktop', isRotated: false } },
  play: async ({ canvasElement, loaded }) => {
    const { budgets } = loaded.app as Loaded;
    await within(canvasElement).findAllByText('Available to Budget');
    budgets.opened().change({ note: 'Story note', month: budgets.opened().view().today.slice(0, 7), categoryId: null });
    const words = await waitFor(() => {
      const w = canvasElement.querySelector<HTMLElement>('.toast-words');
      if (!w) throw new Error('no toast');
      return w;
    });
    const oneLine = words.getBoundingClientRect().height;
    words.textContent = 'A message that goes on and on. '.repeat(12);
    await expect(words.getBoundingClientRect().height).toBeCloseTo(2 * oneLine, 0);
    const width = (selector: string) =>
      (canvasElement.querySelector(selector) as HTMLElement).getBoundingClientRect().width;
    await expect(width('.toast')).toBeLessThanOrEqual(width('.dock'));
    // A tap gives the toast the focus, and all of the message shows.
    (canvasElement.querySelector('.toast') as HTMLElement).focus();
    await expect(words.getBoundingClientRect().height).toBeGreaterThan(2.5 * oneLine);
  },
};

export const ToastAndUndo: Story = {
  play: async ({ canvasElement, loaded }) => {
    const canvas = within(canvasElement);
    const { budgets } = loaded.app as Loaded;
    // A change from anywhere in the app is confirmed the same way; the budget's note is the smallest one.
    await canvas.findAllByText('Available to Budget');
    // A screen reader announces what comes into a status region already there, so the region waits before the toast.
    const regions = canvas.getAllByRole('status');
    budgets.opened().change({ note: 'Story note', month: budgets.opened().view().today.slice(0, 7), categoryId: null });
    const toast = await waitFor(() => {
      const t = canvasElement.querySelector<HTMLElement>('.toast');
      if (!t) throw new Error('no toast');
      return t;
    });
    await expect(regions).toContain(toast.closest('[role="status"]'));
    await expect(toast).toHaveTextContent('Note saved');
    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(canvasElement.querySelector('.toast')).toHaveTextContent('Undone'));
    await expect(
      within(canvasElement.querySelector('.toast') as HTMLElement).getByRole('button', { name: 'Redo' }),
    ).toBeVisible();
  },
};
