// The Accounts tab over the demo budget: the accounts by group, and an account's register, pushed on the tab's own
// navigation stack, read a page at a time and searched (tabs/accounts/accounts-view.tsx). No pull to refresh (UI-14).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { SETS } from '../../fixtures/adversarial';
import { viewOfStory } from '../../fixtures/money-audit';
import { expectLabelsWhole, expectSignsOnTheLeft } from '../../fixtures/money-checks';
import { openTab, readToEnd, settled } from '../../fixtures/gestures';
import { CHANGES, changedLoader } from '../../fixtures/changes';
import { GENERATED } from '../../fixtures/generated';
import { adversarialLoader, demoLoader, loadingLoader, onBudget, reopeningLoader } from '../../fixtures/screen';
import { AccountsTab } from './accounts-view';

const meta = {
  title: 'Screens/Accounts',
  component: AccountsTab,
  ...onBudget(demoLoader),
  play: async ({ canvasElement }) => {
    await openTab(canvasElement, /^Accounts$/);
  },
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

/** Opens the first budget account's register and waits for its rows. */
async function openRegister(root: HTMLElement) {
  const group = await waitFor(() => {
    const g = root.querySelector('.ios-section');
    if (!g) throw new Error('no accounts');
    return g as HTMLElement;
  });
  const account = within(group)
    .getAllByRole('button')
    .find((b) => !b.classList.contains('acct-group'));
  if (!account) throw new Error('no account');
  await userEvent.click(account);
  await waitFor(() => expect(root.querySelectorAll('ios-page').length).toBe(2));
  await waitFor(() => expect(root.querySelectorAll('ios-page:last-of-type .reg-row').length).toBeGreaterThan(0));
  return root.querySelector('ios-page:last-of-type') as HTMLElement;
}

export const Accounts: Story = {
  play: async (context) => {
    await meta.play(context);
    await expect(await within(context.canvasElement).findByText('Budget Accounts')).toBeVisible();
  },
};

export const RegisterPages: Story = {
  ...onBudget(adversarialLoader(SETS.manyTransactions)),
  play: async (context) => {
    await meta.play(context);
    const register = await openRegister(context.canvasElement);
    await readToEnd(register, 'No older transactions');
    await expect(register.querySelectorAll('.reg-row').length).toBeGreaterThan(40);
  },
};

export const Search: Story = {
  play: async (context) => {
    await meta.play(context);
    const register = await openRegister(context.canvasElement);
    await settled();
    const payee = register.querySelector('.reg-row .tx-payee')?.textContent?.trim();
    if (!payee) throw new Error('no payee to search for');
    await userEvent.type(within(register).getByRole('searchbox'), payee);
    await waitFor(() => expect(register.querySelector('.search-summary')).not.toBeNull());
    await waitFor(() => {
      const payees = [...register.querySelectorAll('.reg-row .tx-payee')].map((p) => p.textContent?.trim());
      expect(payees.length).toBeGreaterThan(0);
      expect(payees.every((p) => p?.includes(payee))).toBe(true);
    });
    // The total the search writes is the sum of the rows it found, every one of them drawn here.
    const view = viewOfStory(context.loaded);
    if (!view) throw new Error('no budget');
    const read = (t: string | null | undefined) =>
      view.currency.parse((t ?? '').replace(/[^\d.,\-−]/g, '').replace('−', '-')) ?? Number.NaN;
    const rows = [...register.querySelectorAll('.reg-row .amount .money')].map((m) => read(m.textContent));
    const total = read(register.querySelector('[data-derived="search-total"]')?.textContent);
    await expect(view.currency.format(rows.reduce((s, n) => s + n, 0))).toBe(view.currency.format(total));
  },
};

export const ManyAccounts: Story = {
  ...onBudget(adversarialLoader(SETS.manyAccounts, SETS.longNames)),
  play: async (context) => {
    await meta.play(context);
    await expect(await within(context.canvasElement).findByText('Account 40')).toBeInTheDocument();
  },
};

/**
 * A register row by keyboard (UI-15): its cleared dot is a button of its own, not inside the row's, and the row's tap is
 * a button beside it, named by the payee it shows, that opens the transaction.
 */
export const RegisterKeyboard: Story = {
  play: async (context) => {
    await meta.play(context);
    const register = await openRegister(context.canvasElement);
    const row = register.querySelector<HTMLElement>('.reg-row:not(.waiting)');
    if (!row) throw new Error('no row');
    const payee = row.querySelector('.tx-payee')?.textContent?.trim() ?? '';
    const dot = within(row).getByRole('button', { name: /cleared/i });
    await expect(dot.parentElement?.closest('button, [role="button"]')).toBeNull();
    const open = within(row).getByRole('button', {
      name: new RegExp(`^${payee.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
    });
    await expect(open.contains(dot)).toBe(false);
    // A tap on the row's words lands on its button, and a tap on the dot on the dot.
    row.scrollIntoView({ block: 'center' });
    await settled();
    const at = (el: Element) => {
      const r = el.getBoundingClientRect();
      return context.canvasElement.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    };
    await expect(at(row.querySelector('.tx-payee') as Element)).toBe(open);
    await expect(at(row.querySelector('.amount') as Element)).toBe(open);
    await expect(dot.contains(at(dot))).toBe(true);
    dot.focus();
    await userEvent.tab();
    await expect(context.canvasElement.ownerDocument.activeElement).toBe(open);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(context.canvasElement.ownerDocument.querySelector('ios-sheet')).not.toBeNull());
  },
};

/** Right to left: a register's outflows keep their minus sign before the digits (UI-30). */
export const RightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent)),
  globals: { dir: 'rtl' },
  play: async (context) => {
    await meta.play(context);
    await expectSignsOnTheLeft(context.canvasElement);
    const register = await openRegister(context.canvasElement);
    await settled();
    await expect(await expectSignsOnTheLeft(register)).toBeGreaterThan(0);
  },
};

/** AX5 with the widest figures the budget takes: every balance in the list and the register is whole, never cut. */
export const LargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async (context) => {
    await meta.play(context);
    await settled();
    await expect(await expectLabelsWhole(context.canvasElement, '.money')).toBeGreaterThan(0);
    const register = await openRegister(context.canvasElement);
    await settled();
    // Once the push has finished sliding the register in.
    await waitFor(() =>
      expect(Math.round(register.getBoundingClientRect().left)).toBe(
        Math.round(context.canvasElement.getBoundingClientRect().left),
      ),
    );
    await expect(await expectLabelsWhole(register, '.money')).toBeGreaterThan(0);
  },
};

/** The first open of a budget, nothing of it kept yet: grey rows, words for a screen reader, and no balance. */
export const Loading: Story = {
  ...onBudget(loadingLoader),
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    await waitFor(() => expect(root.querySelector('ios-page .pending-skeleton')).not.toBeNull());
    await expect(root.querySelector('.pending-said')).toHaveTextContent('Loading your budget…');
    await expect(root.querySelector('.money')).toBeNull();
    await expect(root.querySelector('.add-fab')).toBeNull();
  },
};

/** Opened again: the accounts this phone listed last, with a bar for each balance, until the budget is read. */
export const Reopening: Story = {
  ...onBudget(reopeningLoader),
  // No figure is drawn to read back against the engine: the play checks there is none.
  parameters: { moneyAudit: false },
  play: async (context) => {
    await meta.play(context);
    const list = await waitFor(() => {
      const el = context.canvasElement.querySelector<HTMLElement>('ios-page .figures-pending');
      if (!el) throw new Error('no pending list');
      return el;
    });
    await expect(list.querySelectorAll('.acct').length).toBeGreaterThan(1);
    await expect(list.hasAttribute('inert')).toBe(true);
    for (const m of list.querySelectorAll('.money')) await expect(m.textContent).not.toMatch(/\d/);
  },
};

/** A credit card added owing ₹1,250.40: listed with what it owes, in red. */
export const CreditCard: Story = {
  ...onBudget(changedLoader(CHANGES.creditCard)),
  play: async (context) => {
    await meta.play(context);
    const row = (await within(context.canvasElement).findByText('Visa Platinum')).closest('.ios-row') as HTMLElement;
    await expect(row.querySelector('.acct-balance')).toHaveClass('neg');
    await expect(row.querySelector('.money')).toHaveTextContent('−$1,250.40');
  },
};

/** Desktop's six flags, a dot each on the register's rows. */
export const Flags: Story = {
  ...onBudget(changedLoader(CHANGES.flags)),
  play: async (context) => {
    await meta.play(context);
    const register = await openRegister(context.canvasElement);
    await waitFor(() => expect(register.querySelectorAll('.flag-dot').length).toBe(6));
  },
};

/** Schedules: a register's Scheduled Transactions band starts folded; unfolded, it lists what is coming, each with its amount. */
export const Scheduled: Story = {
  ...onBudget(changedLoader(CHANGES.scheduled)),
  play: async (context) => {
    await meta.play(context);
    localStorage.removeItem('dd.phone.scheduledFolded');
    const register = await openRegister(context.canvasElement);
    const band = await waitFor(() => within(register).getByRole('button', { name: /Scheduled Transactions/ }));
    await expect(band).toHaveAttribute('aria-expanded', 'false');
    // Folded rows stay mounted in a closed fold (Collapse), hidden until it opens.
    await expect(register.querySelectorAll('.ios-collapse.closed .scheduled-row').length).toBe(2);
    await expect(register.querySelector('.scheduled-row')).not.toBeVisible();
    await userEvent.click(band);
    await waitFor(() => expect(register.querySelectorAll('.ios-collapse:not(.closed) .scheduled-row').length).toBe(2));
    // Once the fold has faded its rows in.
    await waitFor(() => expect(within(register).getAllByText('Landlord')[0]).toBeVisible());
  },
};

/** Generated amounts at desktop's limits and a tenth of a cent off a cent, in the list and the register, through the audit. */
export const GeneratedAmounts: Story = {
  ...onBudget(adversarialLoader(GENERATED.limits, GENERATED.halfCents)),
  play: async (context) => {
    await meta.play(context);
    const register = await openRegister(context.canvasElement);
    await waitFor(() =>
      expect(Math.round(register.getBoundingClientRect().left)).toBe(
        Math.round(context.canvasElement.getBoundingClientRect().left),
      ),
    );
    await expect(register.querySelectorAll('.reg-row').length).toBeGreaterThan(5);
  },
};
