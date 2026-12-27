// <ios-sheet> on its own: what every sheet in the app shares. A drag from its top past 30% of its height dismisses it,
// a shorter one springs back, and Escape closes it like any other close (kit/sheet.ts, kit/sheet-drag.ts).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import { drag, settled, topOf } from '../fixtures/gestures';
import { type IosSheet, useElementEvent } from '.';

function SheetHarness() {
  const [open, setOpen] = useState(true);
  const ref = useRef<IosSheet>(null);
  useElementEvent(ref, 'closed', () => setOpen(false));
  return (
    <main className="app">
      <p role="status">{open ? 'Sheet open' : 'Sheet closed'}</p>
      {!open && (
        // Plain text on the page, not the browser's grey button, which the brand's dark label fails contrast on.
        <button
          type="button"
          style={{ background: 'none', color: 'inherit', border: 0, padding: '12px 16px' }}
          onClick={() => setOpen(true)}
        >
          Open Sheet
        </button>
      )}
      {open && (
        <ios-sheet ref={ref} label="Example Sheet">
          <div className="ios-page-body" style={{ padding: '72px 16px' }}>
            <p>A sheet at the large detent.</p>
          </div>
        </ios-sheet>
      )}
    </main>
  );
}

const meta = {
  title: 'Primitives/Sheet',
  component: SheetHarness,
} satisfies Meta<typeof SheetHarness>;
export default meta;
type Story = StoryObj<typeof meta>;

const dialogOf = (root: HTMLElement) => {
  const dialog = root.querySelector('ios-sheet')?.shadowRoot?.querySelector('dialog');
  if (!dialog) throw new Error('no sheet');
  return dialog;
};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const dialog = dialogOf(canvasElement);
    await expect(dialog.open).toBe(true);
    await expect(dialog.getAttribute('aria-label')).toBe('Example Sheet');
  },
};

export const DragPastThirtyPercentDismisses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = dialogOf(canvasElement);
    const height = dialog.getBoundingClientRect().height;
    await settled();
    // Short of 30%, slowly: it springs back.
    await drag(dialog, { ...topOf(dialog), dy: height * 0.25 });
    await expect(canvas.getByRole('status')).toHaveTextContent('Sheet open');
    await expect(dialog.open).toBe(true);
    // Past 30%: it goes.
    await drag(dialog, { ...topOf(dialog), dy: height * 0.35 });
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('Sheet closed'));
  },
};

export const EscapeCloses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = dialogOf(canvasElement);
    await settled();
    // Escape reaches a modal dialog as its cancel event; a synthetic key press cannot make the browser send it.
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('Sheet closed'));
  },
};
