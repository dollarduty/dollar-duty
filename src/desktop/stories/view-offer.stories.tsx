// The desktop's offer of the phone view (app/ViewOffer.tsx), over the real desktop in a narrow window.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { type DesktopLoaded, desktopAt } from './host';
import { STATES } from './states';

const meta = {
  title: 'Desktop/View offer',
  ...STATES.typical,
  render: (args, context) => {
    const { app } = context.loaded as unknown as DesktopLoaded;
    const narrow = { ...app, device: { ...app.device, view: { ...app.device.view, offer: () => 'phone' as const } } };
    return desktopAt({ hash: '#/budget' })(args, { ...context, loaded: { ...context.loaded, app: narrow } });
  },
  parameters: {
    moneyAudit: false,
    viewport: {
      options: {
        narrow: { name: 'Narrow window (500×760)', styles: { width: '500px', height: '760px' }, type: 'desktop' },
      },
    },
  },
  globals: { viewport: { value: 'narrow', isRotated: false } },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** The page moves down for the bar, so it covers nothing; closed, the bar goes and the page moves back up. */
export const Offered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = (await canvas.findByRole('button', { name: 'Phone view' })).closest('[role=status]') as HTMLElement;
    const pageTop = () => (canvasElement.querySelector('.dd-titlebar') as HTMLElement).getBoundingClientRect().top;
    await waitFor(() => expect(pageTop()).toBeGreaterThanOrEqual(bar.offsetHeight));
    await userEvent.click(within(bar).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Phone view' })).toBeNull());
    await waitFor(() => expect(pageTop()).toBeLessThan(20));
  },
};
