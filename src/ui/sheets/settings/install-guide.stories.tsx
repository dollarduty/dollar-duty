// The Steps install sheet (sheets/settings/install-guide.tsx): the guide for the phone in hand, over the budget, with
// Done at the bottom. iPhone and Android each read their own three steps.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { InstallGuideSheet } from './install-guide';
import type { InstallPlatform } from './ios-install';

function Harness({ platform }: { platform: InstallPlatform }) {
  const [open, setOpen] = useState(true);
  return (
    <main className="app">
      <p role="status">{open ? 'Guide open' : 'Guide closed'}</p>
      {!open && (
        // Plain text on the page, not the browser's grey button, which the brand's dark label fails contrast on.
        <button
          type="button"
          style={{ background: 'none', color: 'inherit', border: 0, padding: '12px 16px' }}
          onClick={() => setOpen(true)}
        >
          Open Install Guide
        </button>
      )}
      {open && <InstallGuideSheet platform={platform} onClose={() => setOpen(false)} />}
    </main>
  );
}

const meta = {
  title: 'Sheets/Install Guide',
  component: Harness,
  args: { platform: 'ios' },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

const dialogOf = (root: HTMLElement) => {
  const dialog = root.querySelector('ios-sheet')?.shadowRoot?.querySelector('dialog');
  if (!dialog) throw new Error('no sheet');
  return dialog;
};

const checkGuide = async (
  canvasElement: HTMLElement,
  expected: { hero: string; heading: string; titles: string[]; note: string },
) => {
  const canvas = within(canvasElement);
  await waitFor(() => expect(dialogOf(canvasElement).open).toBe(true));
  await expect(canvas.getByRole('status')).toHaveTextContent('Guide open');
  const sheet = canvasElement.querySelector('ios-sheet') as HTMLElement;
  await expect(sheet.querySelector('.ios-install-hero')).toHaveTextContent(`Dollar Duty${expected.hero}`);
  await expect(sheet.querySelector('.ios-section-header')).toHaveTextContent(expected.heading);
  const steps = [...sheet.querySelectorAll('.ios-install-step')];
  await expect(steps.map((s) => s.querySelector('strong')?.textContent)).toEqual(expected.titles);
  await expect(sheet.querySelector('.ios-section-footer')).toHaveTextContent(expected.note);
};

export const Iphone: Story = {
  play: async ({ canvasElement }) => {
    await checkGuide(canvasElement, {
      hero: 'Safari · Home Screen app',
      heading: 'On this iPhone',
      titles: ['Tap Share in Safari', 'Tap Add to Home Screen', 'Open from your Home Screen'],
      note: 'A Home Screen app keeps its own sign-in and saved copy.',
    });
  },
};

export const Android: Story = {
  args: { platform: 'android' },
  play: async ({ canvasElement }) => {
    await checkGuide(canvasElement, {
      hero: 'Chrome · Installed app',
      heading: 'On this Android phone',
      titles: ['Open the Chrome menu', 'Choose Install app', 'Open from your Home Screen'],
      note: 'The installed app keeps its own sign-in and saved copy.',
    });
  },
};

/** Done closes the sheet, as the close button and a drag down do. */
export const DoneCloses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(dialogOf(canvasElement).open).toBe(true));
    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(canvas.getByRole('status')).toHaveTextContent('Guide closed'));
    await expect(canvasElement.querySelector('ios-sheet')).toBeNull();
  },
};
