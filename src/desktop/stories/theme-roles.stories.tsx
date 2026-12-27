// Theme roles: what you can press, what is chosen, and what means money, drawn in light and dark side by side, so a
// change of accent or of a fill shows in both themes at once. Each pane sets its own color-scheme, which picks the side
// of every look.css light-dark() role, whatever the toolbar's Appearance is. The play runs src/theme/look-rules.ts on
// the colours the browser draws in each pane (test/desktop/theme-roles.test.ts runs them on look.css as written):
// pressable is a colour and not text, nothing else wears it, and a chosen fill shows, keeps to the sidebar's chosen
// colour and never looks like money.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { expect } from 'storybook/test';
import type { Rgba } from '../../theme/colour';
import { checkLook, deltaE, type Look, ROLES } from '../../theme/look-rules';
import { Button, Text } from '../kit';
import { reactArgs } from './host';

type Scheme = 'light' | 'dark';

const cell: CSSProperties = {
  padding: '6px 10px',
  borderBottom: '1px solid var(--d-line)',
  fontVariantNumeric: 'tabular-nums',
};
const money: CSSProperties = { unicodeBidi: 'isolate', direction: 'ltr' };
const link: CSSProperties = {
  color: 'var(--d-accent)',
  background: 'none',
  border: 0,
  padding: 0,
  font: 'inherit',
  cursor: 'pointer',
};

/** A budget-like row on a given fill: its name, a link, a red and a green figure. */
function Row({ label, fill, pressed }: { label: string; fill: string; pressed?: string }) {
  return (
    <tr style={{ background: `var(${fill})` }}>
      <td style={cell}>{label}</td>
      <td style={cell}>
        <button type="button" style={link} aria-label={`${pressed ?? 'Open'} (${label})`}>
          {pressed ?? 'Open'}
        </button>
      </td>
      <td style={{ ...cell, color: 'var(--d-neg-text)', textAlign: 'end' }}>
        <span style={money}>−$30.00</span>
      </td>
      <td style={{ ...cell, color: 'var(--d-inflow)', textAlign: 'end' }}>
        <span style={money}>$120.00</span>
      </td>
    </tr>
  );
}

function Pill({ bg, fg, children }: { bg: string; fg: string; children: ReactNode }) {
  return (
    <span
      style={{
        background: `var(${bg})`,
        color: `var(${fg})`,
        borderRadius: 'var(--d-radius-pill)',
        padding: '2px 8px',
        ...money,
      }}
    >
      {children}
    </span>
  );
}

function Pane({ scheme }: { scheme: Scheme }) {
  return (
    <section
      aria-label={scheme === 'light' ? 'Light' : 'Dark'}
      data-scheme={scheme}
      style={{
        colorScheme: scheme,
        background: 'var(--d-page)',
        color: 'var(--d-text)',
        padding: 16,
        display: 'grid',
        gap: 14,
        alignContent: 'start',
      }}
    >
      <Text style={{ fontWeight: 600 }}>{scheme === 'light' ? 'Light' : 'Dark'}</Text>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button variant="primary">Assign</Button>
        <Button>Cancel</Button>
        <button type="button" style={link}>
          Add group
        </button>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" defaultChecked style={{ accentColor: 'var(--d-control-on)' }} /> On
        </label>
        <span style={{ outline: '2px solid var(--d-focus)', outlineOffset: 1, borderRadius: 4, padding: '2px 6px' }}>
          Focused
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ color: 'var(--d-text)' }}>Text</span>
        <span style={{ color: 'var(--d-text-2)' }}>Secondary</span>
        <span style={{ color: 'var(--d-muted)' }}>Caption</span>
        <span style={{ color: 'var(--d-accent)' }}>Pressable</span>
      </div>
      <table
        style={{
          borderCollapse: 'collapse',
          background: 'var(--d-card)',
          border: '1px solid var(--d-card-line)',
          borderRadius: 10,
        }}
      >
        <tbody>
          <Row label="A row" fill="--d-card" />
          <Row label="Under the pointer" fill="--d-hover" />
          <Row label="Picked (budget)" fill="--d-pick-bg" />
          <Row label="Selected (register)" fill="--d-selected" />
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Pill bg="--d-neg-bg" fg="--d-neg-fg">
          −$30.00
        </Pill>
        <Pill bg="--d-pos-bg" fg="--d-pos-fg">
          $120.00
        </Pill>
        <Pill bg="--d-credit-bg" fg="--d-credit-ink">
          $45.00
        </Pill>
        <Pill bg="--d-warn-bg" fg="--d-warn-fg">
          Sync needs you
        </Pill>
        <Pill bg="--d-side-chosen" fg="--d-side-text">
          Sidebar: chosen
        </Pill>
      </div>
      {/* Every role the rules read, as a swatch: the play reads these back. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 4 }}>
        {ROLES.map((role) => (
          <div
            key={role}
            style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11, color: 'var(--d-text-2)' }}
          >
            <span
              data-role={role}
              style={{
                inlineSize: 16,
                blockSize: 16,
                borderRadius: 4,
                border: '1px solid var(--d-chip-line)',
                background: `var(${role})`,
                flex: 'none',
              }}
            />
            {role.replace('--d-', '')}
          </div>
        ))}
      </div>
    </section>
  );
}

function Board() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minBlockSize: '100vh' }}>
      <Pane scheme="light" />
      <Pane scheme="dark" />
    </div>
  );
}

/** A colour as the browser draws it, in sRGB: whatever form getComputedStyle gives, a canvas reads it back. */
function drawn(css: string): Rgba {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d canvas');
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

const meta = {
  title: 'Desktop/Theme roles',
  render: reactArgs(() => <Board />),
  parameters: { settled: false, moneyAudit: false },
  play: async ({ canvasElement }) => {
    const looks: Partial<Record<Scheme, Look>> = {};
    for (const scheme of ['light', 'dark'] as const) {
      const pane = canvasElement.querySelector<HTMLElement>(`[data-scheme="${scheme}"]`);
      if (!pane) throw new Error(`no ${scheme} pane`);
      const look: Look = {};
      for (const swatch of pane.querySelectorAll<HTMLElement>('[data-role]')) {
        const colour = drawn(getComputedStyle(swatch).backgroundColor);
        // A role that resolves to nothing (an undefined ramp step) draws transparent: that is a broken role too.
        await expect(colour[3], `${swatch.dataset.role} draws nothing in ${scheme}`).toBe(1);
        look[swatch.dataset.role as string] = colour;
      }
      looks[scheme] = look;
      const found = checkLook(look, scheme).map((x) => `${scheme}: ${x.rule}: ${x.detail}`);
      await expect(found, found.join('\n')).toEqual([]);
    }
    // Each pane drew its own theme: were color-scheme not to reach the roles, both would be light, and pass unseen.
    const page = (s: Scheme) => looks[s]?.['--d-page'] ?? drawn('transparent');
    await expect(deltaE(page('light'), page('dark')), 'the panes drew one theme').toBeGreaterThan(0.5);
  },
} satisfies Meta;
export default meta;
type Story = StoryObj;

/** Both themes, side by side. */
export const Both: Story = {};
