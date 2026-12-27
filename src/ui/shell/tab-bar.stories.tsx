// The dock's tab bar and + (src/styles/shell/shell.css).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { Icon } from '../kit';

function Dock() {
  return (
    <div className="dock">
      <nav className="tabbar">
        <button type="button" className="on">
          <Icon name="budget" />
          Budget
        </button>
        <button type="button">
          <Icon name="activity" />
          Activity
        </button>
      </nav>
      <button type="button" className="add-fab" aria-label="Add Transaction">
        +
      </button>
    </div>
  );
}

const meta = { title: 'Shell/Tab Bar', component: Dock } satisfies Meta<typeof Dock>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The + sits above the bar's end and the bar takes the dock's whole width; the room left of the + lets taps through. */
export const PlusAboveFullBar: Story = {
  play: async ({ canvasElement }) => {
    const find = (s: string) => canvasElement.querySelector(s) as HTMLElement;
    const box = (s: string) => find(s).getBoundingClientRect();
    await expect(box('.add-fab').bottom).toBeLessThanOrEqual(box('.tabbar').top);
    await expect(Math.abs(box('.tabbar').width - box('.dock').width)).toBeLessThan(1);
    await expect(Math.abs(box('.add-fab').right - box('.tabbar').right)).toBeLessThan(1);
    await expect(getComputedStyle(find('.dock')).pointerEvents).toBe('none');
    await expect(getComputedStyle(find('.tabbar')).pointerEvents).toBe('auto');
  },
};
