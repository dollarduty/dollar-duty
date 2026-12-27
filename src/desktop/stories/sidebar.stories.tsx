// The desktop's sidebar, the real one, in every state the design loop looks at. Drawn on the
// Budget page, as it always sits beside one.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = { title: 'Desktop/Sidebar', render: desktopAt({ hash: '#/schedules' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
export const Empty: Story = { ...STATES.empty };
/** Forty accounts more. */
export const Dense: Story = { ...STATES.dense };
export const LongNames: Story = { ...STATES.longNames };
export const LargeAndNegative: Story = { ...STATES.large };
export const Dark: Story = { ...STATES.large, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.large, globals: { dir: 'rtl' } };
export const Zoom200: Story = { ...STATES.large, globals: { viewport: { value: 'zoom200', isRotated: false } } };
