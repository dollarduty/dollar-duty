import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Docs, type DocsProps } from './docs';

/** The docs with their place kept here, not in Storybook's address. */
function Site({ page }: { page: string }) {
  const [place, setPlace] = useState<DocsProps['place']>({ page });
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  return (
    <Docs
      place={place}
      onGo={(to) => setPlace({ ...to, moved: true })}
      dark={dark}
      onToggleTheme={() => setDark((d) => !d)}
    />
  );
}

const meta = {
  title: 'Landing/Docs',
  component: Site,
  args: { page: 'start' },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Site>;
export default meta;
type Story = StoryObj<typeof meta>;

const DESKTOP = { viewport: { value: 'desktop', isRotated: false } };
const PHONE = { viewport: { value: 'iphone15', isRotated: false } };

/** Search finds a part by its heading and opens the page there, clear of the bar. */
export const Searching: Story = {
  globals: PHONE,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole('button', { name: 'Menu' }));
    await userEvent.type(c.getByRole('searchbox'), 'reconcile{Enter}');
    await waitFor(() =>
      expect(c.getByRole('heading', { level: 1 })).toHaveTextContent('Adding and importing transactions'),
    );
    await expect(c.queryByRole('searchbox')).toBeNull();
    const heading = c.getByRole('heading', { name: 'Reconcile' });
    await expect(heading).toHaveFocus();
    const bar = canvasElement.querySelector('.landing-nav') as HTMLElement;
    await expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(bar.getBoundingClientRect().bottom);
  },
};

export const Computer: Story = { globals: DESKTOP };
export const ComputerDark: Story = {
  name: 'Computer, dark',
  args: { page: 'ynab' },
  globals: { ...DESKTOP, theme: 'dark' },
};
export const Phone: Story = {
  globals: PHONE,
  play: async () => {
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
};
