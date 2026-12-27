// The figure each tab leads with: green when the money is there, red when it is short, a plain card otherwise. Its
// amount shrinks to fit rather than wrap, down to the widest amount desktop takes.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { SummaryPill } from './summary-pill';

const meta = {
  title: 'Patterns/SummaryPill',
  component: SummaryPill,
  decorators: [
    (Story) => (
      <main className="app" style={{ padding: 16 }}>
        {Story()}
      </main>
    ),
  ],
  args: { amount: '$1,234.56', label: 'Available to Budget', tone: 'pos' },
} satisfies Meta<typeof SummaryPill>;
export default meta;
type Story = StoryObj<typeof SummaryPill>;

export const Positive: Story = {
  play: async ({ canvasElement }) => {
    // The amount is read out whole, however far it had to shrink.
    await expect(within(canvasElement).getByRole('img', { name: '$1,234.56' })).toBeVisible();
  },
};
export const Negative: Story = { args: { amount: '−$310.00', label: 'Overbudgeted', tone: 'neg' } };
export const Zero: Story = { args: { amount: '$0.00', label: 'Spent This Month', tone: 'zero' } };
export const Widest: Story = {
  args: { amount: '−$9,999,999,999.99' },
  play: async ({ canvasElement }) => {
    const pill = canvasElement.querySelector('.summary-pill') as HTMLElement;
    await expect(pill.scrollWidth).toBeLessThanOrEqual(pill.clientWidth + 1);
  },
};
