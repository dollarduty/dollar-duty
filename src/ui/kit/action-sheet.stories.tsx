// The confirmation every destructive action asks first: the action in red, a safer way out when there is one, and
// Cancel on its own below. A tap outside is Cancel too.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { ActionSheet } from './action-sheet';

function Harness({ other }: { other: boolean }) {
  const [open, setOpen] = useState(true);
  const [said, setSaid] = useState('Asking');
  const close = (what: string) => () => {
    setSaid(what);
    setOpen(false);
  };
  return (
    <main className="app">
      <p role="status">{said}</p>
      <ActionSheet
        open={open}
        title="This transaction will be deleted."
        action="Delete Transaction"
        other={other ? { label: 'Keep a Copy', run: close('Kept') } : undefined}
        onAction={close('Deleted')}
        onCancel={close('Cancelled')}
      />
    </main>
  );
}

const meta = {
  title: 'Patterns/ActionSheet',
  component: Harness,
  args: { other: false },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof Harness>;

const dialog = (root: HTMLElement) => within(root).getByRole('alertdialog', { name: 'Delete Transaction' });
/** Waits for the sheet to finish sliding away: until then the row just tapped still shows pressed. */
const gone = (root: HTMLElement) => waitFor(() => expect(root.querySelector('.ios-action-sheet')).toBeNull());

export const Confirm: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(dialog(canvasElement)).getByRole('button', { name: 'Delete Transaction' }));
    await waitFor(() => expect(within(canvasElement).getByRole('status')).toHaveTextContent('Deleted'));
    await gone(canvasElement);
  },
};

export const Cancel: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(dialog(canvasElement)).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(canvasElement).getByRole('status')).toHaveTextContent('Cancelled'));
    await gone(canvasElement);
  },
};

export const WithSaferWayOut: Story = {
  args: { other: true },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(dialog(canvasElement)).getByRole('button', { name: 'Keep a Copy' }));
    await waitFor(() => expect(within(canvasElement).getByRole('status')).toHaveTextContent('Kept'));
    await gone(canvasElement);
  },
};
