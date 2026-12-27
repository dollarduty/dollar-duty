// The phone view's offer of the desktop (view-offer-bar.tsx), over the real app.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { demoLoader, type Loaded } from '../fixtures/screen';
import { Providers } from '../fixtures/providers';
import { Main } from './screen';
import { ViewOfferBar } from './view-offer-bar';

const meta = {
  title: 'Shell/View offer',
  loaders: [
    async () => {
      const { budgets, device } = await demoLoader();
      return { app: { budgets, device: { ...device, view: { ...device.view, offer: () => 'desktop' } } } };
    },
  ],
  render: (_args, { loaded }) => {
    const { budgets, device } = loaded.app as Loaded;
    return (
      <Providers budgets={budgets} device={device}>
        {(open, view) => (
          <div className="app">
            <Main key={view.path} view={view} open={open} onSignOut={() => {}} />
            <ViewOfferBar />
          </div>
        )}
      </Providers>
    );
  },
  parameters: { moneyAudit: false },
  globals: { viewport: { value: undefined, isRotated: false } },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** The page moves down for the bar, so it covers nothing; closed, the bar goes and the page moves back up. */
export const Offered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = (await canvas.findByRole('button', { name: 'Desktop view' })).closest('[role=status]') as HTMLElement;
    const pageTop = () => (canvasElement.querySelector('.appbar-leading') as HTMLElement).getBoundingClientRect().top;
    await waitFor(() => expect(pageTop()).toBeGreaterThanOrEqual(bar.offsetHeight));
    await userEvent.click(within(bar).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(canvas.queryByRole('button', { name: 'Desktop view' })).toBeNull());
    await waitFor(() => expect(pageTop()).toBeLessThan(20));
  },
};
