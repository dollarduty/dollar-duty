// The search field at the top of a list. Its placeholder is its name, and the keyboard's Search key puts the keyboard
// away rather than reloading the page.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { SearchBox } from './search-box';

function Harness({ label }: { label: string }) {
  const [value, setValue] = useState('');
  return (
    <main className="app" style={{ padding: 16 }}>
      <SearchBox value={value} label={label} onInput={setValue} />
      <p role="status">{value ? `Searching for ${value}` : 'Not searching'}</p>
    </main>
  );
}

const meta = {
  title: 'Patterns/SearchBox',
  component: Harness,
  args: { label: 'Search transactions' },
} satisfies Meta<typeof Harness>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TypeAndSubmit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('searchbox', { name: 'Search transactions' });
    await userEvent.type(field, 'Rent{Enter}');
    await expect(canvas.getByRole('status')).toHaveTextContent('Searching for Rent');
    await expect(field).not.toHaveFocus();
  },
};
