// The Budget page's two biggest budgets, apart from budget.stories.tsx because they are the slowest stories to play
// (each is audited again at three narrower widths): the test run plays a file's stories one after another, and files
// side by side.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = {
  title: 'Desktop/Budget, big',
  render: desktopAt({ hash: '#/budget' }),
  ...STATES.typical,
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** 520 categories in 26 groups, 40 accounts. */
export const Dense: Story = { ...STATES.dense };
export const LongNames: Story = { ...STATES.longNames };
