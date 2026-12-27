// The Activity tab over the demo budget: every account's transactions by day, read a page at a time as the list nears
// its end, and searched by payee (tabs/activity/activity-view.tsx). Unlike Budget, it has no pull to refresh (UI-14).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { SETS } from '../../fixtures/adversarial';
import { expectLabelsWhole, expectSignsOnTheLeft } from '../../fixtures/money-checks';
import { openTab, readToEnd, settled } from '../../fixtures/gestures';
import { adversarialLoader, demoLoader, loadingLoader, onBudget } from '../../fixtures/screen';
import { ActivityTab } from './activity-view';

const meta = {
  title: 'Screens/Activity',
  component: ActivityTab,
  ...onBudget(demoLoader),
  play: async ({ canvasElement }) => {
    await openTab(canvasElement, /^Activity/);
  },
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

const rows = (root: HTMLElement) => root.querySelectorAll('.reg-row').length;

export const Transactions: Story = {
  play: async (context) => {
    await meta.play(context);
    await waitFor(() => expect(rows(context.canvasElement)).toBeGreaterThan(0));
  },
};

export const RegisterPages: Story = {
  ...onBudget(adversarialLoader(SETS.manyTransactions)),
  play: async (context) => {
    await meta.play(context);
    await waitFor(() => expect(rows(context.canvasElement)).toBeGreaterThan(0));
    // The first page is 40 transactions' whole days; the rest come a page at a time as the end nears, until none are left.
    await readToEnd(context.canvasElement, 'No older transactions');
    // Days far off screen draw as empty boxes of their height, so the days are counted, not the rows: one a day here.
    await expect(context.canvasElement.querySelectorAll('.day-section').length).toBeGreaterThan(40);
  },
};

export const Search: Story = {
  play: async (context) => {
    await meta.play(context);
    const canvas = within(context.canvasElement);
    await settled();
    const field = await canvas.findByRole('searchbox', { name: 'Search transactions' });
    const payee = context.canvasElement.querySelector('.reg-row .tx-payee')?.textContent?.trim();
    if (!payee) throw new Error('no payee to search for');
    await userEvent.type(field, payee);
    const summary = await waitFor(() => {
      const s = context.canvasElement.querySelector<HTMLElement>('.search-summary');
      if (!s) throw new Error('no summary');
      return s;
    });
    await expect(summary).toHaveAttribute('role', 'status');
    await waitFor(() => {
      const payees = [...context.canvasElement.querySelectorAll('.reg-row .tx-payee')].map((p) =>
        p.textContent?.trim(),
      );
      expect(payees.length).toBeGreaterThan(0);
      expect(payees.every((p) => p?.includes(payee))).toBe(true);
    });
  },
};

/** Right to left: every outflow keeps its minus sign before the digits (UI-30). */
export const RightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent)),
  globals: { dir: 'rtl' },
  play: async (context) => {
    await meta.play(context);
    await waitFor(() => expect(rows(context.canvasElement)).toBeGreaterThan(0));
    await settled();
    await expect(await expectSignsOnTheLeft(context.canvasElement)).toBeGreaterThan(0);
  },
};

/** AX5 with the widest figures the budget takes: every amount on the list is whole, never cut. */
export const LargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async (context) => {
    await meta.play(context);
    await waitFor(() => expect(rows(context.canvasElement)).toBeGreaterThan(0));
    await settled();
    await expect(await expectLabelsWhole(context.canvasElement, '.money')).toBeGreaterThan(0);
  },
};

/** Before the budget is read: grey rows, not "Nothing to show", and no Add Transaction yet. */
export const Loading: Story = {
  ...onBudget(loadingLoader),
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    await waitFor(() => expect(root.querySelector('.activity .pending-skeleton')).not.toBeNull());
    await expect(within(root).queryByText('Nothing to show')).toBeNull();
    await expect(root.querySelector('.add-fab')).toBeNull();
    await expect(root.querySelector('.activity .pending-said')).toHaveTextContent('Loading your budget…');
  },
};
