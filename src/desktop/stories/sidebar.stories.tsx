// The desktop's sidebar, the real one, in every state the design loop looks at. Drawn on the
// Budget page, as it always sits beside one.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = { title: 'Desktop/Sidebar', render: desktopAt({ hash: '#/schedules' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
/** The search is an icon in the head, before the button that folds the sidebar; folded, it has a slot under Payees, and
 *  every icon on the rail stands the same small gap from the next. */
export const SearchInTheHead: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const side = within(await page.findByRole('navigation', { name: 'Sidebar' }, { timeout: 10_000 }));
    const box = (el: Element) => el.getBoundingClientRect();
    // One at a time: the other is hidden.
    const search = () => side.getByRole('button', { name: /^Search/ });
    const fold = page.getByRole('button', { name: 'Collapse sidebar' });
    await expect(box(search()).right).toBeLessThanOrEqual(box(fold).left);
    await expect(Math.abs(box(search()).top - box(fold).top)).toBeLessThan(6);
    await userEvent.click(fold);
    const payees = side.getByRole('link', { name: 'Payees' });
    await waitFor(() => expect(box(search()).top).toBeGreaterThanOrEqual(box(payees).bottom));
    const rail = [...canvasElement.querySelectorAll('.dd-side .dd-nav :is(a, button)')]
      .filter((el) => el.getClientRects().length > 0)
      .map(box);
    const gaps = rail.slice(1).map((b, i) => Math.round(b.top - rail[i].bottom));
    await expect(rail).toHaveLength(6);
    await expect(gaps[0]).toBeGreaterThan(0);
    await expect(new Set(gaps).size).toBe(1);
    // Left open, as the other stories find it.
    await userEvent.click(page.getByRole('button', { name: 'Expand sidebar' }));
  },
};
export const Empty: Story = { ...STATES.empty };
/** Forty accounts more. */
export const Dense: Story = { ...STATES.dense };
export const LongNames: Story = { ...STATES.longNames };
export const LargeAndNegative: Story = { ...STATES.large };
export const Dark: Story = { ...STATES.large, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.large, globals: { dir: 'rtl' } };
export const Zoom200: Story = { ...STATES.large, globals: { viewport: { value: 'zoom200', isRotated: false } } };
