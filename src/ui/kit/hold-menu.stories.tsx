// A row's menu, opened by touch and hold (or a right click): the row lifts over a dimmed page and its menu grows out of
// it. Hold a row, slide onto an item and let go, or let go first and tap one. The hold never also taps the row.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { menuIcon, type MenuItem } from './bar-menu';
import { HOLD_MENU_MS, useHoldMenu } from './hold-menu';

const icons = {
  add: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8'),
  edit: menuIcon('M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4'),
  delete: menuIcon('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'),
};

function Row({ name, amount, say }: { name: string; amount: string; say: (s: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const groups: MenuItem[][] = [
    [
      { label: 'Add Transaction', icon: icons.add, onSelect: () => say(`Add Transaction: ${name}`) },
      { label: 'Edit Category', icon: icons.edit, onSelect: () => say(`Edit Category: ${name}`) },
    ],
    [{ label: 'Delete Transaction', icon: icons.delete, destructive: true, onSelect: () => say(`Delete: ${name}`) }],
  ];
  const held = useHoldMenu(ref, groups, { label: name });
  return (
    <>
      <button type="button" ref={ref} className="ios-row" aria-haspopup="dialog" onClick={() => say(`Tapped ${name}`)}>
        <span className="ios-row-label grow">{name}</span>
        <bdi className="ios-row-value" style={{ unicodeBidi: 'isolate', direction: 'ltr' }}>
          {amount}
        </bdi>
      </button>
      {held}
    </>
  );
}

function Harness() {
  const [said, say] = useState('Nothing yet');
  return (
    <main className="app" style={{ padding: 16 }}>
      <p role="status">{said}</p>
      <div className="ios-group">
        <Row name="Rent" amount="$1,200.00" say={say} />
        <Row name="Groceries" amount="$310.45" say={say} />
        <Row name="Phone" amount="$45.00" say={say} />
      </div>
    </main>
  );
}

const meta = {
  title: 'Patterns/HoldMenu',
  component: Harness,
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof Harness>;

const row = (root: HTMLElement, name: string) => within(root).getByRole('button', { name: new RegExp(`^${name}`) });
const menu = () => within(document.body).getByRole('dialog', { name: 'Groceries' });
const touch = (type: string, el: Element) => {
  const box = el.getBoundingClientRect();
  return fireEvent(
    el,
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 5,
      pointerType: 'touch',
      isPrimary: true,
      button: 0,
      clientX: box.left + 20,
      clientY: box.top + box.height / 2,
    }),
  );
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Opened by a right click, as a mouse opens it: the row lifted, the menu under it. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    fireEvent.contextMenu(row(canvasElement, 'Groceries'));
    await waitFor(() => expect(menu()).toBeVisible());
  },
};

/** An item tapped runs, and the menu goes. */
export const Pick: Story = {
  play: async ({ canvasElement }) => {
    fireEvent.contextMenu(row(canvasElement, 'Groceries'));
    // Once it has grown in: until then the item is still under the finger's way in.
    await waitFor(() => expect(menu()).toBeVisible());
    await pause(500);
    await userEvent.click(within(menu()).getByRole('button', { name: 'Edit Category' }));
    await waitFor(() =>
      expect(within(canvasElement).getByRole('status')).toHaveTextContent('Edit Category: Groceries'),
    );
    await waitFor(() => expect(document.querySelector('.hold-menu')).toBeNull());
  },
};

/** A finger held on the row opens the menu, and the touch that opened it does not also tap the row. */
export const HoldDoesNotTap: Story = {
  play: async ({ canvasElement }) => {
    const groceries = row(canvasElement, 'Groceries');
    touch('pointerdown', groceries);
    await pause(HOLD_MENU_MS + 100);
    touch('pointerup', groceries);
    groceries.click();
    await waitFor(() => expect(menu()).toBeVisible());
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Nothing yet');
  },
};
