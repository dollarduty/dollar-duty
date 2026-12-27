// Settings, the real window over the real page: its sections, its search, and what closing it goes back to.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = { title: 'Desktop/Settings', render: desktopAt({ hash: '#/settings' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

const opened = async (canvasElement: HTMLElement) =>
  within(await waitFor(() => within(canvasElement.ownerDocument.body).getByRole('dialog', { name: 'Settings' })));

export const Budget: Story = {};
export const Dark: Story = { render: desktopAt({ hash: '#/settings/transactions' }), globals: { theme: 'dark' } };
export const RightToLeft: Story = { render: desktopAt({ hash: '#/settings/export' }), globals: { dir: 'rtl' } };
export const Zoom200: Story = { globals: { viewport: { value: 'zoom200', isRotated: false } } };

/** Opened from Schedules' account menu it lies over Schedules; its section is in the address; Escape goes back there. */
export const OverThePageItCameFrom: Story = {
  render: desktopAt({ hash: '#/budget' }),
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const side = within(await waitFor(() => within(canvasElement).getByRole('navigation', { name: 'Sidebar' })));
    await userEvent.click(side.getByRole('link', { name: 'Schedules' }));
    await userEvent.click(side.getByRole('button', { name: /account menu$/ }));
    await userEvent.click(await within(doc.body).findByRole('menuitem', { name: 'Export…' }));
    const settings = await opened(canvasElement);
    await expect(settings.getByRole('button', { name: 'Export' })).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(settings.getByRole('heading', { name: 'Export' })).toBeVisible());
    await expect(settings.queryByRole('heading', { name: 'Appearance' })).toBeNull();
    await expect(canvasElement.querySelector('.dd-side a[aria-current="page"]')).toHaveTextContent('Schedules');
    await userEvent.click(settings.getByRole('button', { name: 'Appearance' }));
    await expect(doc.location.hash).toBe('#/settings/appearance');
    await waitFor(() => expect(settings.getByRole('heading', { name: 'Appearance' })).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(doc.location.hash).toBe('#/schedules'));
    await waitFor(() => expect(within(doc.body).queryByRole('dialog')).toBeNull());
  },
};

/** A search looks through every section's words; Escape clears it first, back to the section it was on. */
export const Search: Story = {
  play: async ({ canvasElement }) => {
    const settings = await opened(canvasElement);
    const shown = () => settings.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    await expect(shown()).toEqual(['Budget', 'Plan settings']);
    const field = settings.getByRole('searchbox', { name: 'Search settings' });
    await userEvent.type(field, 'csv');
    await expect(shown()).toEqual(['Export']);
    await userEvent.clear(field);
    await userEvent.type(field, 'no such setting');
    await expect(settings.queryAllByRole('heading', { level: 3 })).toEqual([]);
    await expect(settings.getByRole('status')).toHaveTextContent('no such setting');
    await userEvent.keyboard('{Escape}');
    await expect(shown()).toEqual(['Budget', 'Plan settings']);
  },
};
