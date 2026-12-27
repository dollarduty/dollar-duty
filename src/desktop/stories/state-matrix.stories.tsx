// The state matrix (state-matrix/): every control in the desktop's frame in every state it can be in, light and dark,
// drawn by the app's own CSS, with the places they disagree counted above each surface. No budget.
import type { Meta, StoryObj } from '@storybook/react-vite';
import '../theme.css';
import { reactArgs } from './host';
import { StateMatrix } from './state-matrix/StateMatrix';

const meta = {
  title: 'Desktop/State matrix',
  parameters: { settled: false, moneyAudit: false },
  globals: { viewport: { value: undefined, isRotated: false } },
} satisfies Meta;
export default meta;
type Story = StoryObj;

export const Matrix: Story = { render: reactArgs(() => <StateMatrix />) };
