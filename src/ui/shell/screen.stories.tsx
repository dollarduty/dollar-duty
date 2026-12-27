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
