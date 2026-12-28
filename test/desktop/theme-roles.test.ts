// The desktop's colour roles keep apart what must look different, in both themes (src/theme/look-rules.ts): what you can
// press is a colour and not text, nothing else wears it, and what is chosen shows, keeps to the sidebar's chosen colour
// and never looks like money. On the tokens as look.css writes them; the Desktop/Theme roles story runs the same rules
// on the colours the browser draws.
import { describe, expect, it } from 'vitest';
import { parseColour, rgbaToOklch } from '../../src/theme/colour';
import { checkLook, type Look, ROLES } from '../../src/theme/look-rules';
import { definitions, parse, parseSelectors, readStyles, resolveTokens } from '../support/css.mjs';
import { rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

const ROOT = new URL('../..', import.meta.url).pathname;

/** look.css's :root tokens, one theme's side of each light-dark(). */
function tokens(theme: 'light' | 'dark'): Record<string, string | null> {
  const found: Record<string, string> = {};
  for (const rule of parse(readStyles(ROOT, 'src/desktop/look.css').css))
    if (rule.kind === 'style' && !rule.contexts.length && parseSelectors(rule.selector).includes(':root'))
      Object.assign(found, definitions(rule));
  const resolved = resolveTokens(found) as Record<string, string | null>;
  return Object.fromEntries(Object.entries(resolved).map(([k, v]) => [k, v === null ? null : scheme(v, theme)]));
}
/** The roles the rules read, as colours. */
function look(theme: 'light' | 'dark'): Look {
  const side = tokens(theme);
  return Object.fromEntries(ROLES.map((role) => [role, rgba(role, side)]));
}

for (const theme of ['light', 'dark'] as const)
  describe(`the desktop's roles keep apart, ${theme}`, () => {
    const check = listed('every one holds');
    const found = checkLook(look(theme), theme);
    for (const rule of [
      'pressable is a colour',
      'pressable is not text',
      'nothing else looks pressable',
      'chosen shows',
      'chosen is not money',
      "chosen is the sidebar's chosen colour",
      'text reads on chosen',
    ])
      check(rule, () => {
        const broken = found.filter((x) => x.rule === rule).map((x) => x.detail);
        expect(broken, broken.join('\n')).toEqual([]);
      });
  });

// In dark, a fill stands out by its colour, never by its light: none is brighter than the secondary text. The sidebar's
// overdrawn pill was white (2026-12-07), 16:1 on the sidebar and the brightest thing on the screen, and glared.
describe('in dark, no fill outshines the text', () => {
  const check = listed('every one holds');
  const dark = tokens('dark');
  const lightness = (name: string) => rgbaToOklch(rgba(name, dark))[0];
  const fills = Object.keys(dark).filter(
    (name) =>
      /^--d-(?![a-z]-)[a-z0-9-]*(bg|fill|pill|chosen|selected|row|hover|card|page|band|layer)$|^--d-side$/.test(name) &&
      parseColour(dark[name] ?? '') !== null,
  );
  it('finds the fills', () =>
    expect(fills).toEqual(expect.arrayContaining(['--d-side-neg-pill', '--d-neg-bg', '--d-accent-fill', '--d-card'])));
  // The yellow pill is YNAB's own, as bright as the secondary text (2026-12-26): it stays under the text itself.
  const under = (fill: string) => (fill === '--d-credit-bg' ? '--d-text' : '--d-text-2');
  for (const fill of fills) check(fill, () => expect(lightness(fill)).toBeLessThan(lightness(under(fill))));
});

// The rules catch what they are for: the navy accent's dark side (2026-12-04), and the dark red figures, which drawn
// bare would read as the coral that was dark's accent until 2026-12-28.
describe('the rules catch the looks they were written against', () => {
  const dark = look('dark');
  const at = (overrides: Look) => checkLook({ ...dark, ...overrides }, 'dark').map((x) => x.rule);
  const step = (css: string) => rgba(css, {});
  it("navy's dark lavender accent reads as text", () => {
    const lavender = step('oklch(84% 0.079 275.7)');
    expect(at({ '--d-accent': lavender })).toEqual(
      expect.arrayContaining(['pressable is a colour', 'pressable is not text']),
    );
  });
  it("the dark lavender picked row is not the dark sidebar's chosen sage", () => {
    expect(at({ '--d-pick-bg': step('oklch(33.6% 0.065 277.6)') })).toContain("chosen is the sidebar's chosen colour");
  });
  it("the old orange accent's peach pick sits on a warning's fill", () => {
    expect(
      checkLook({ ...look('light'), '--d-pick-bg': step('oklch(95% 0.025 38.9)') }, 'light').map((x) => x.rule),
    ).toContain('chosen is not money');
  });
  it('bare, the dark red figures would read as the old coral accent', () => {
    // Checked as a theme that draws red bare (light's rules), on dark's colours.
    expect(
      checkLook({ ...dark, '--d-accent': step('oklch(74% 0.118 39.2)') }, 'light').some(
        (x) => x.rule === 'nothing else looks pressable' && x.detail.startsWith('--d-neg-text'),
      ),
    ).toBe(true);
  });
});
