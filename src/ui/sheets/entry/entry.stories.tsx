// The New Transaction sheet, opened from the dock over the demo budget as a person opens it. The amount fills from the
// right like a till (1 is 0.01), the type menu sets its sign, and Save records exactly that amount, signed, for the
// engine to send (sheets/entry/entry.tsx, sheets/entry/entry-form.ts).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { settled } from '../../fixtures/gestures';
import { demoLoader, type Loaded, onBudget } from '../../fixtures/screen';
import { EntrySheet } from './entry';

const meta = {
  title: 'Sheets/Entry',
  component: EntrySheet,
  ...onBudget(demoLoader),
  play: async ({ canvasElement }) => {
    await settled();
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Add Transaction' }));
    await waitFor(() => expect(sheet(canvasElement)).not.toBeNull());
  },
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

/** The sheet's own <dialog> is in its shadow root, out of Testing Library's reach; its contents are not. */
const sheet = (root: HTMLElement) => root.ownerDocument.querySelector('ios-sheet[label="New Transaction"]');
const body = (root: HTMLElement) => within(root.ownerDocument.body);
const amount = (root: HTMLElement) => body(root).getByRole('button', { name: /^Amount\b/ });

/** Opens the pad if it is not open, and types `keys` on it. */
async function type(root: HTMLElement, keys: string) {
  if (!body(root).queryByRole('button', { name: 'Done' })) await userEvent.click(amount(root));
  await body(root).findByRole('button', { name: 'Done' });
  for (const k of keys) await userEvent.click(body(root).getByRole('button', { name: k === '<' ? 'back' : k }));
}

/** Saves the sheet as it is, past the no-category question, and waits for it to close. */
async function save(root: HTMLElement) {
  if (body(root).queryByRole('button', { name: 'Done' }))
    await userEvent.click(body(root).getByRole('button', { name: 'Done' }));
  await userEvent.click(body(root).getByRole('button', { name: 'Save' }));
  const anyway = await body(root)
    .findByRole('button', { name: 'Save Without Category' })
    .catch(() => null);
  if (anyway) await userEvent.click(anyway);
  await waitFor(() => expect(sheet(root)).toBeNull());
}

export const New: Story = {
  play: async (context) => {
    await meta.play(context);
    await expect(amount(context.canvasElement)).toHaveAccessibleName(/^Amount, minus \$/);
  },
};

export const TillEntry: Story = {
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    await type(root, '1');
    await expect(amount(root)).toHaveAccessibleName('Amount, minus $0.01');
    await type(root, '2345');
    await expect(amount(root)).toHaveAccessibleName('Amount, minus $123.45');
    // The delete key is named by its code, not its word (UI-08).
    await type(root, '<');
    await expect(amount(root)).toHaveAccessibleName('Amount, minus $12.34');
  },
};

/** Spending saves as money out, Inflow as money in: the same digits, the sign the menu shows. */
export const SignAndSave: Story = {
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    const { budgets } = context.loaded.app as Loaded;
    // In their account, sent already or not: a slow machine syncs before this looks.
    const cents = () =>
      budgets
        .opened()
        .view()
        .accounts.flatMap((a) => a.transactions.map((t) => t.amount))
        .filter((n) => Math.abs(n) === 0.01);

    await type(root, '1');
    await save(root);
    await waitFor(() => expect(cents()).toEqual([-0.01]));

    await meta.play(context);
    await type(root, '1');
    await userEvent.click(body(root).getByRole('button', { name: 'Done' }));
    await userEvent.selectOptions(body(root).getByRole('combobox', { name: 'Transaction type' }), 'Inflow');
    await expect(amount(root)).toHaveAccessibleName('Amount, plus $0.01');
    await save(root);
    await waitFor(() => expect(cents().sort((a, b) => a - b)).toEqual([-0.01, 0.01]));
  },
};

/** A flag named from the entry it is for: the row then says the name, and so does the budget. */
export const NameAFlag: Story = {
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    const { budgets } = context.loaded.app as Loaded;
    if (body(root).queryByRole('button', { name: 'Done' }))
      await userEvent.click(body(root).getByRole('button', { name: 'Done' }));
    await userEvent.click(body(root).getByRole('radio', { name: 'Blue' }));
    await userEvent.click(await body(root).findByRole('button', { name: /^Edit Flags/ }));
    const name = await body(root).findByRole('textbox', { name: 'Blue flag’s name' });
    await settled();
    await userEvent.type(name, 'Work{Enter}');
    await waitFor(() => expect(budgets.opened().view().flagNames).toEqual({ Blue: 'Work' }));
    await expect(await body(root).findByRole('radio', { name: 'Work (Blue flag)' })).toBeChecked();
  },
};

/** A split's line given a payee of its own; the other line goes by the transaction's, shown in grey. */
export const PayeeOfALine: Story = {
  play: async (context) => {
    await meta.play(context);
    const root = context.canvasElement;
    const { budgets } = context.loaded.app as Loaded;
    const press = async (name: string | RegExp) => userEvent.click(await body(root).findByRole('button', { name }));
    await type(root, '3000');
    await press('Done');
    await press(/^Category/);
    await press(/^Split/);
    await settled();
    await userEvent.type(await body(root).findByRole('textbox', { name: 'Line 1 amount' }), '10');
    await userEvent.click((await body(root).findAllByRole('button', { name: /^Payee/ }))[0]);
    await settled();
    await userEvent.type(await body(root).findByPlaceholderText('Find or add a payee'), 'Florist{Enter}');
    await settled();
    await waitFor(() => expect(body(root).getAllByRole('button', { name: /^Payee/ })[0]).toHaveTextContent('Florist'));
    await expect(body(root).getAllByRole('button', { name: /^Payee/ })[1]).toHaveTextContent('None');
    // Back is the page stack's own button, in its shadow root. The stack takes no Back while a page is sliding away.
    const stack = root.ownerDocument.querySelector('ios-sheet ios-nav-stack');
    await waitFor(() => expect(stack).not.toHaveAttribute('popping'));
    stack?.shadowRoot?.querySelector<HTMLElement>('.back')?.click();
    await settled();
    await body(root).findByRole('button', { name: 'Save' });
    await save(root);
    await waitFor(() =>
      expect(Object.values(budgets.opened().view().linePayees).map((p) => p.name)).toEqual(['Florist']),
    );
  },
};
