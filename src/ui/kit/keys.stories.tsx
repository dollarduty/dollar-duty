// The app's number pad, filling an amount from the right as a till does (kit/keys.tsx): 1 is 0.01, then 0.12, then 1.23.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { applyTillKey, NumberKeys } from '.';

function TillPad({ digits = 2 }: { digits?: number }) {
  const [text, setText] = useState('');
  const [done, setDone] = useState('');
  return (
    <main className="app" style={{ display: 'grid', alignContent: 'end', minHeight: '100vh' }}>
      <output aria-label="Amount" style={{ font: '600 34px/41px system-ui', textAlign: 'end', padding: '16px' }}>
        {text || '0'}
      </output>
      {done && <p role="status">Entered {done}</p>}
      <div className="keypad">
        <NumberKeys
          haptics={false}
          onKey={(k) => setText((t) => applyTillKey(t, k, digits))}
          onDone={() => setDone(text)}
          doneDisabled={!text}
        />
      </div>
    </main>
  );
}

const meta = {
  title: 'Primitives/NumberKeys',
  component: TillPad,
} satisfies Meta<typeof TillPad>;
export default meta;
type Story = StoryObj<typeof TillPad>;

export const TillEntry: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const amount = canvas.getByLabelText('Amount');
    const press = (name: string) => userEvent.click(canvas.getByRole('button', { name }));
    await expect(canvas.getByRole('button', { name: 'Done' })).toBeDisabled();
    await press('1');
    await expect(amount).toHaveTextContent('0.01');
    await press('2');
    await expect(amount).toHaveTextContent('0.12');
    await press('3');
    await expect(amount).toHaveTextContent('1.23');
    // The delete key is named by its code, not its word (UI-08).
    await press('back');
    await expect(amount).toHaveTextContent('0.12');
    await press('Done');
    await expect(canvas.getByText(/^Entered/)).toHaveTextContent('Entered 0.12');
  },
};

export const NoDecimals: Story = {
  args: { digits: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '1' }));
    await userEvent.click(canvas.getByRole('button', { name: '0' }));
    await expect(canvas.getByLabelText('Amount')).toHaveTextContent(/^10$/);
  },
};
