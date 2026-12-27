// The "…" at the right of a bar and the menu it hangs: groups between separators, a check on a switch that is on, a
// row that cannot run yet. A tap outside or Escape closes it, and a row's action runs once.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { settled } from '../fixtures/gestures';
import { BarActions, menuIcon } from './bar-menu';

function Harness() {
  const [ran, setRan] = useState<string[]>([]);
  const [hidden, setHidden] = useState(true);
  const run = (what: string) => () => setRan((r) => [...r, what]);
  return (
    <main className="app" style={{ display: 'flex', justifyContent: 'flex-end', padding: 16 }}>
      <p role="status">{ran.length ? `Ran ${ran.join(', ')}` : 'Nothing run'}</p>
      <BarActions
        groups={[
          [
            { label: 'Edit Categories', icon: menuIcon('M4 6h16M4 12h16M4 18h16'), onSelect: run('Edit Categories') },
            {
              label: 'Show Hidden',
              icon: menuIcon('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z'),
              checked: !hidden,
              onSelect: () => setHidden(!hidden),
            },
          ],
          [
            {
              label: 'Export',
              detail: 'Connect a budget first',
              icon: menuIcon('M12 4v12M6 10l6 6 6-6'),
              disabled: true,
              onSelect: run('Export'),
            },
          ],
        ]}
      />
    </main>
  );
}

const meta = {
  title: 'Patterns/BarMenu',
  component: Harness,
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

const body = (root: HTMLElement) => within(root.ownerDocument.body);

export const RunAnItem: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'More' }));
    await userEvent.click(await body(canvasElement).findByRole('button', { name: 'Edit Categories' }));
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Ran Edit Categories');
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog', { name: 'More' })).toBeNull());
  },
};

export const ASwitch: Story = {
  play: async ({ canvasElement }) => {
    const more = within(canvasElement).getByRole('button', { name: 'More' });
    await userEvent.click(more);
    await expect(await body(canvasElement).findByRole('button', { name: 'Show Hidden' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await userEvent.click(body(canvasElement).getByRole('button', { name: 'Show Hidden' }));
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog', { name: 'More' })).toBeNull());
    await userEvent.click(more);
    await expect(await body(canvasElement).findByRole('button', { name: 'Show Hidden' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // The menu is drawn on the body, outside the story: closed here, so the next story finds only its own.
    await settled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog', { name: 'More' })).toBeNull());
  },
};

export const EscapeCloses: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'More' }));
    await expect(await body(canvasElement).findByRole('button', { name: /Export/ })).toBeDisabled();
    await settled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog', { name: 'More' })).toBeNull());
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Nothing run');
  },
};

/**
 * The keyboard path (UI-13): focus moves to the first item, Tab goes round the items that can run and stays in the
 * menu, Escape closes it and focus goes back to "…".
 */
export const KeyboardPath: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const item = async (label: string) => (await body(canvasElement).findByText(label)).closest('button');
    const more = within(canvasElement).getByRole('button', { name: 'More' });
    more.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(async () => expect(doc.activeElement).toBe(await item('Edit Categories')));
    await userEvent.tab();
    await expect(doc.activeElement).toBe(await item('Show Hidden'));
    await userEvent.tab();
    await expect(doc.activeElement).toBe(await item('Edit Categories'));
    await userEvent.tab({ shift: true });
    await expect(doc.activeElement).toBe(await item('Show Hidden'));
    await settled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(doc.querySelector('.bar-menu')).toBeNull());
    await expect(doc.activeElement).toBe(more);
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Nothing run');
  },
};
