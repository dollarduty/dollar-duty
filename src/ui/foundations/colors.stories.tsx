// The app's colours as the stylesheets name them (src/styles/ios/tokens.css), each drawn in the current Appearance.
// The semantic name beside each is the role the token plays; the CSS keeps the --ios-* name.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

const COLORS: [token: string, role: string][] = [
  ['--ios-label', 'color.text.primary'],
  ['--ios-secondary-label', 'color.text.secondary'],
  ['--ios-tertiary-label', 'color.text.tertiary'],
  ['--ios-tint', 'color.action.primary'],
  ['--ios-on-tint', 'color.action.on-primary'],
  ['--ios-tint-soft', 'color.action.soft'],
  ['--ios-red', 'color.money.negative'],
  ['--ios-green', 'color.money.positive'],
  ['--ios-inflow', 'color.money.inflow'],
  ['--ios-inflow-soft', 'color.money.inflow-soft'],
  ['--ios-on-inflow', 'color.money.on-inflow'],
  ['--ios-magic', 'gradient.accent.magic'],
  ['--ios-on-magic', 'color.accent.on-magic'],
  ['--ios-warn-bg', 'color.status.warning-bg'],
  ['--ios-warn-text', 'color.status.warning-text'],
  ['--ios-grouped-bg', 'color.surface.page'],
  ['--ios-grouped-cell', 'color.surface.cell'],
  ['--ios-grouped-cell-pressed', 'color.surface.cell-pressed'],
  ['--ios-card', 'color.surface.card'],
  ['--ios-sheet-bg', 'color.surface.sheet'],
  ['--ios-keypad-bg', 'color.surface.keypad'],
  ['--ios-key-bg', 'color.surface.key'],
  ['--ios-fill', 'color.fill.secondary'],
  ['--ios-fill-tertiary', 'color.fill.tertiary'],
  ['--ios-separator', 'color.border.separator'],
  ['--ios-segment-on', 'color.surface.segment-on'],
];

function Palette() {
  return (
    <main
      style={{ background: 'var(--ios-grouped-bg)', color: 'var(--ios-label)', padding: '16px', minHeight: '100vh' }}
    >
      <h1 style={{ font: '700 28px/34px system-ui', margin: '0 0 12px' }}>Colours</h1>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' }}>
        {COLORS.map(([token, role]) => (
          <li key={token} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              data-token={token}
              aria-hidden="true"
              style={{
                inlineSize: '44px',
                blockSize: '44px',
                borderRadius: '10px',
                background: `var(${token})`,
                boxShadow: 'inset 0 0 0 1px var(--ios-separator)',
              }}
            />
            <span style={{ display: 'grid' }}>
              <code style={{ font: '600 15px/20px ui-monospace, monospace' }}>{token}</code>
              <span style={{ font: '400 13px/18px system-ui', color: 'var(--ios-secondary-label)' }}>{role}</span>
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}

const meta = {
  title: 'Foundations/Colors',
  component: Palette,
} satisfies Meta<typeof Palette>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Light: Story = {
  globals: { theme: 'light' },
  play: async ({ canvasElement }) => {
    // Every token resolves to a colour: a renamed or deleted token would leave its swatch transparent.
    for (const swatch of canvasElement.querySelectorAll<HTMLElement>('[data-token]')) {
      const { backgroundColor, backgroundImage } = getComputedStyle(swatch);
      await expect(backgroundColor !== 'rgba(0, 0, 0, 0)' || backgroundImage !== 'none', swatch.dataset.token).toBe(
        true,
      );
    }
  },
};

export const Dark: Story = { ...Light, globals: { theme: 'dark' } };
