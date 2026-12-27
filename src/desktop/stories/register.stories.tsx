// The desktop's account register, the real one, in every state the design loop looks at.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { notIn } from './ink';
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
export const Laptop: Story = { render: desktopAt({ hash: '#/accounts' }), globals: { viewport: { value: 'laptop', isRotated: false } } };
/** The register's commands are in the accent: the heads that sort, and an unflagged row's flag. */
export const CommandsSayPress: Story = {
  render: desktopAt({ hash: '#/accounts' }),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('.dd-flag-col button')).not.toBeNull(), { timeout: 10_000 });
    await expect(notIn(canvasElement, '--d-accent', ['.dd-sort', '.dd-flag-col button[data-none]'])).toEqual([]);
  },
};

/** Cleared and Uncleared are filters. One started here ends with a click on the page; Working Balance is only a figure. */
export const BalanceFilters: Story = {
  render: desktopAt({ hash: '#/accounts' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    // The rows have Cleared buttons of their own.
    const balances = within(await waitFor(() => canvasElement.querySelector<HTMLElement>('.dd-balances') ?? Promise.reject(new Error('no header yet')), { timeout: 10_000 }));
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

/** A register nobody has changed shows its reconciled transactions, on new YNAB's rules too (its own register hides
 *  them): rows left out unasked look like missing data. Hidden from the menu, a chip says so and brings them back. */
export const ReconciledShown: Story = {
  render: desktopAt({ hash: '#/accounts/DEMO-A1' }),
  loaders: [
    async () => {
      localStorage.removeItem('dd.desktop.registerColumns');
      const app = await adversarialPhone(({ month }) => [
        { entityType: 'transaction', entityId: 'DSK-LOCKED', accountId: 'DEMO-A1', categoryId: 'A16', amount: -12.5, payeeId: 'DEMO-P0', date: `${month}-01`, cleared: 'Reconciled', accepted: true, memo: null },
      ]);
      return { app: { ...app, budgets: withView(app.budgets, (v) => ({ ...v, rules: 'nynab' as const })) } };
    },
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await page.findByLabelText('Reconciled', {}, { timeout: 10_000 });
    await expect(page.queryByText('Reconciled hidden')).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Account menu' }));
    await userEvent.click(await body.findByRole('menuitem', { name: 'Hide reconciled transactions' }));
    await page.findByText('Reconciled hidden');
    await waitFor(() => expect(page.queryByLabelText('Reconciled')).toBeNull());
    await userEvent.click(page.getByRole('button', { name: 'Show reconciled transactions' }));
    await page.findByLabelText('Reconciled');
    await expect(page.queryByText('Reconciled hidden')).toBeNull();
  },
};
