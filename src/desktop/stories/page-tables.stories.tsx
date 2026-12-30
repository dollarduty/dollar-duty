// The pages that are one table (Schedules, Payees): the tools over it, and the table right under them.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = {
  title: 'Desktop/Page tables',
  render: desktopAt({ hash: '#/schedules' }),
  ...STATES.typical,
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** As much room above the tools as between them and the table. */
export const ToolsEvenlySpaced: Story = {
  play: async ({ canvasElement }) => {
    const find = (selector: string) =>
      waitFor(
        () => {
          const found = canvasElement.querySelector(selector);
          if (!found) throw new Error(`no ${selector} yet`);
          return found.getBoundingClientRect();
        },
        { timeout: 10_000 },
      );
    const button = await find('.dd-page-tools button');
    const tools = await find('.dd-page-tools');
    const table = await find('.dd-page-table');
    await expect(Math.abs(button.top - tools.top - (table.top - button.bottom))).toBeLessThan(1);
  },
};
