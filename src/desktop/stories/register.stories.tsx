// The desktop's account register, the real one, in every state the design loop looks at.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { withView } from '../../ui/fixtures/demo';
import { adversarialPhone } from '../../ui/fixtures/adversarial';
import { STATES } from './states';

const checking = desktopAt({ hash: '#/accounts/DEMO-A1' });
const meta = { title: 'Desktop/Register', render: checking, ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
export const AllAccounts: Story = { render: desktopAt({ hash: '#/accounts' }) };
export const Empty: Story = { ...STATES.empty, render: desktopAt({ hash: '#/accounts' }) };
/** 240 transactions more in Checking. */
export const Dense: Story = { ...STATES.dense };
export const LongNames: Story = { ...STATES.longNames, render: desktopAt({ hash: '#/accounts' }) };
/** ₹9,99,99,99,999.99 in and out, and a single paisa. */
export const LargeAndNegative: Story = { ...STATES.large };
export const Overspent: Story = { ...STATES.overspent, render: desktopAt({ hash: '#/accounts/DEMO-A2' }) };
export const Dark: Story = { ...STATES.large, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.large, globals: { dir: 'rtl' } };
export const RightToLeftDark: Story = { ...STATES.large, globals: { dir: 'rtl', theme: 'dark' } };
export const Zoom200: Story = { ...STATES.large, globals: { viewport: { value: 'zoom200', isRotated: false } } };
export const Laptop: Story = {
  render: desktopAt({ hash: '#/accounts' }),
  globals: { viewport: { value: 'laptop', isRotated: false } },
};

/** Cleared and Uncleared are filters. One started here ends with a click on the page; Working Balance is only a figure. */
export const BalanceFilters: Story = {
  render: desktopAt({ hash: '#/accounts' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    // The rows have Cleared buttons of their own.
    const balances = within(
      await waitFor(
        () => canvasElement.querySelector<HTMLElement>('.dd-balances') ?? Promise.reject(new Error('no header yet')),
        { timeout: 10_000 },
      ),
    );
    const cleared = await balances.findByRole('button', { name: /^Cleared/ });
    await expect(balances.queryByRole('button', { name: /^Working Balance/ })).toBeNull();
    await userEvent.click(cleared);
    await waitFor(() => expect(cleared).toHaveAttribute('aria-pressed', 'true'));
    // A control keeps it: more filters can be added to it.
    await userEvent.click(page.getByPlaceholderText(/^Search/));
    await expect(cleared).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(page.getByRole('heading', { name: 'All accounts' }));
    await waitFor(() => expect(cleared).toHaveAttribute('aria-pressed', 'false'));
    await userEvent.click(cleared);
    await waitFor(() => expect(cleared).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(cleared);
    await waitFor(() => expect(cleared).toHaveAttribute('aria-pressed', 'false'));
  },
};

/** The Flag and Cleared heads sit centred over the marks in their columns: their sort arrow takes no room. */
export const IconHeadsOverTheirMarks: Story = {
  play: async ({ canvasElement }) => {
    const middle = (selector: string) =>
      waitFor(
        () => {
          const found = canvasElement.querySelector(selector);
          if (!found) throw new Error(`no ${selector} yet`);
          const box = found.getBoundingClientRect();
          return box.left + box.width / 2;
        },
        { timeout: 10_000 },
      );
    const flagHead = await middle('.dd-register thead .dd-flag-col .dd-sort-head > svg:not(.dd-sort-arrow)');
    const flag = await middle('.dd-register tr[data-split-of] .dd-flag-col svg');
    await expect(Math.abs(flagHead - flag)).toBeLessThan(1);
    const clearedHead = await middle('.dd-register thead .dd-cleared');
    const cleared = await middle('.dd-register tr[data-split-of] .dd-cleared');
    await expect(Math.abs(clearedHead - cleared)).toBeLessThan(1);
  },
};

/** View's panel holds all it offers with no sideways scroll: its quick choices of dates wrap. */
export const ViewPanel: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('button', { name: 'View' }, { timeout: 10_000 }));
    const panel = await body.findByRole('dialog', { name: 'View' });
    const card = panel.closest<HTMLElement>('.k-popover')!;
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    const edge = card.getBoundingClientRect();
    for (const choice of panel.querySelectorAll('.k-chip, .k-select, .dd-view-check')) {
      const box = choice.getBoundingClientRect();
      await expect(box.left).toBeGreaterThanOrEqual(edge.left);
      await expect(box.right).toBeLessThanOrEqual(edge.right);
    }
  },
};

/** A register nobody has changed shows its reconciled transactions, on new YNAB's rules too (its own register hides
 *  them): rows left out unasked look like missing data. Hidden from View, a chip says so and brings them back. */
export const ReconciledShown: Story = {
  render: desktopAt({ hash: '#/accounts/DEMO-A1' }),
  loaders: [
    async () => {
      localStorage.removeItem('dd.desktop.registerColumns');
      const app = await adversarialPhone(({ month }) => [
        {
          entityType: 'transaction',
          entityId: 'DSK-LOCKED',
          accountId: 'DEMO-A1',
          categoryId: 'A16',
          amount: -12.5,
          payeeId: 'DEMO-P0',
          date: `${month}-01`,
          cleared: 'Reconciled',
          accepted: true,
          memo: null,
        },
      ]);
      return { app: { ...app, budgets: withView(app.budgets, (v) => ({ ...v, rules: 'nynab' as const })) } };
    },
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await page.findByLabelText('Reconciled', {}, { timeout: 10_000 });
    await expect(page.queryByText('Reconciled hidden')).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'View' }));
    await userEvent.click(await body.findByRole('checkbox', { name: 'Show reconciled transactions' }));
    await page.findByText('Reconciled hidden');
    await waitFor(() => expect(page.queryByLabelText('Reconciled')).toBeNull());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog', { name: 'View' })).toBeNull());
    await userEvent.click(page.getByRole('button', { name: 'Show reconciled transactions' }));
    await page.findByLabelText('Reconciled');
    await expect(page.queryByText('Reconciled hidden')).toBeNull();
  },
};
