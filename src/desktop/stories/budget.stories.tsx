// The desktop's Budget page, the real one, in every state the design loop looks at.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = { title: 'Desktop/Budget', render: desktopAt({ hash: '#/budget' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
export const Empty: Story = { ...STATES.empty };
// Dense and LongNames are in budget-big.stories.tsx: the slowest two, in a file of their own so the test run plays
// them beside these.
/** ₹9,99,99,99,999.99 in and out, and a single paisa. */
// Figures wider than their columns end in "…": the columns' width comes from the window (model/budget-grid.ts figureWidth).
export const LargeAndNegative: Story = { ...STATES.large };
/** Overspent categories and an Overbudgeted month. */
export const Overspent: Story = { ...STATES.overspent };
export const ThreeMonths: Story = { render: desktopAt({ hash: '#/budget', months: 3 }) };
export const TwoMonthsDark: Story = {
  ...STATES.overspent,
  render: desktopAt({ hash: '#/budget', months: 2 }),
  globals: { theme: 'dark' },
};
export const Dark: Story = { ...STATES.overspent, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.overspent, globals: { dir: 'rtl' } };
export const RightToLeftDark: Story = { ...STATES.overspent, globals: { dir: 'rtl', theme: 'dark' } };
/** A 1440×900 window at 200% zoom: 720×450 CSS pixels. */
export const Zoom200: Story = { ...STATES.overspent, globals: { viewport: { value: 'zoom200', isRotated: false } } };
export const Laptop: Story = { globals: { viewport: { value: 'laptop', isRotated: false } } };

/** The month card's note and Quick Budget's icon say what
 *  it is at once, on hover: a native title took a second to show, and never showed to the keyboard. */
export const MonthToolsSayWhatTheyAre: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const note = await waitFor(() => body.getAllByRole('button', { name: /^Add a note, / })[0]);
    await expect(note).not.toHaveAttribute('title');
    // A click, so the mouse is what's in use: react-aria shows a tip on hover only then.
    await userEvent.click(canvasElement.ownerDocument.body);
    const quick = body.getAllByRole('button', { name: /^Quick budget/ })[0];
    await expect(quick).not.toHaveAttribute('title');
    await userEvent.hover(quick);
    await waitFor(() => expect(body.getByRole('tooltip')).toHaveTextContent('Quick budget'), { timeout: 2000 });
  },
};

/** New YNAB's inspector (Inspector.tsx): a category's name opens it, and a target is made from its Target card. */
/** Some of a group's categories picked, its mixed checkbox clears them, as new YNAB's does; pressed again, it picks all. */
export const GroupBoxMixedClears: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const group = await waitFor(() => {
      const box = doc.querySelector<HTMLInputElement>('input.dd-pick[aria-label^="Select every category in "]');
      expect(box).not.toBeNull();
      return box as HTMLInputElement;
    });
    const label = group.getAttribute('aria-label') as string;
    const groupBox = () => doc.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) as HTMLInputElement;
    const rows = () => [...doc.querySelectorAll<HTMLTableRowElement>('tr[data-category-row]')];
    // The group's first category rows follow its own row; pick two of them by their boxes.
    const groupRow = groupBox().closest('tr') as HTMLTableRowElement;
    const mine: HTMLTableRowElement[] = [];
    for (
      let r = groupRow.nextElementSibling;
      r instanceof HTMLTableRowElement && r.dataset.categoryRow;
      r = r.nextElementSibling
    )
      mine.push(r);
    expect(mine.length, 'a group with at least three categories').toBeGreaterThanOrEqual(3);
    for (const r of mine.slice(0, 2)) await userEvent.click(r.querySelector('input.dd-pick') as HTMLInputElement);
    await waitFor(() => expect(groupBox().indeterminate).toBe(true));
    await userEvent.click(groupBox());
    await waitFor(() => expect(rows().filter((r) => r.dataset.selected !== undefined)).toEqual([]));
    expect(groupBox().checked).toBe(false);
    expect(groupBox().indeterminate).toBe(false);
    await userEvent.click(groupBox());
    await waitFor(() => expect(groupBox().checked).toBe(true));
  },
};

export const InspectorCreatesATarget: Story = {
  play: async ({ canvasElement }) => {
    const name = await waitFor(() =>
      canvasElement.ownerDocument.querySelector<HTMLElement>('tr[data-category-row] .dd-name'),
    );
    if (!name) throw new Error('no category row');
    await userEvent.click(name);
    const panel = await waitFor(() => {
      const aside = canvasElement.ownerDocument.querySelector<HTMLElement>('aside.dd-inspector');
      if (!aside) throw new Error('no inspector');
      return aside;
    });
    await userEvent.click(within(panel).getByRole('button', { name: 'Create target' }));
    // Its switch is drawn as the rows' one over the names is: the same tray, the chosen one the same card on it.
    const drawn = (tray: Element | null) => {
      const chosen = tray?.querySelector('button[aria-pressed="true"]');
      if (!tray || !chosen) throw new Error('no switch');
      const [t, c] = [getComputedStyle(tray), getComputedStyle(chosen)];
      return [t.backgroundColor, t.borderRadius, c.backgroundColor, c.borderRadius, c.boxShadow, c.height];
    };
    await expect(drawn(within(panel).getByRole('group', { name: 'How often' }))).toEqual(
      drawn(canvasElement.ownerDocument.querySelector('.dd-names-head .dd-rows-control')),
    );
    const amount = within(panel).getByRole('textbox', { name: 'Amount' });
    // The field is always left to right, but its figure starts where the other fields' words do.
    if (panel.matches(':dir(rtl)')) await expect(getComputedStyle(amount).textAlign).toBe('right');
    await userEvent.type(amount, '150');
    await userEvent.click(within(panel).getByRole('button', { name: 'Save target' }));
    await waitFor(() => expect(within(panel).getByText(/^Set aside another .*150\.00 each month$/)).toBeVisible());
    await expect(name.closest('tr')).toHaveAttribute('data-selected');
  },
};
/** The inspector with a target, in right-to-left: the panel docks at the reading end, the start of the line. */
export const InspectorRightToLeft: Story = { ...InspectorCreatesATarget, globals: { dir: 'rtl' } };
export const InspectorDark: Story = { ...InspectorCreatesATarget, globals: { theme: 'dark' } };
